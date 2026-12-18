#include <windows.h>
#include <shlobj.h>
#include <aclapi.h>
#include <cstddef>

#pragma comment(lib, "Advapi32.lib")
#pragma comment(lib, "Shell32.lib")
#pragma comment(lib, "Ole32.lib")

#include <cstdint>
#include <cwchar>
#include <cwctype>
#include <vector>
#include <limits>
#include <iostream>
#include <sstream>
#include <string>

#include "equinox-local-shell-control.h"

namespace {
constexpr DWORD kKillOnJobClose = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
// Resolve only normal, absolute local paths inside EL's per-user application
// data folder. The known folder comes from Windows, not the caller's arguments.
std::wstring PrivateStateTarget(const wchar_t* target, std::wstring* root) {
  wchar_t localAppData[MAX_PATH]{};
  if (FAILED(SHGetFolderPathW(nullptr, CSIDL_LOCAL_APPDATA | CSIDL_FLAG_DONT_VERIFY,
      nullptr, SHGFP_TYPE_CURRENT, localAppData))) return {};
  *root = std::wstring(localAppData) + L"\\Equinox Local";
  if (root->size() < 4 || (*root)[1] != L':' || (*root)[2] != L'\\' ||
      GetDriveTypeW(root->substr(0, 3).c_str()) != DRIVE_FIXED) return {};
  const std::wstring requested(target);
  if (requested.size() < root->size() || requested.size() >= 32767 ||
      requested.find(L'/') != std::wstring::npos) return {};
  std::wstring resolved(32768, L'\0');
  const DWORD length = GetFullPathNameW(requested.c_str(), static_cast<DWORD>(resolved.size()), resolved.data(), nullptr);
  if (!length || length >= resolved.size()) return {};
  resolved.resize(length);
  // Do not accept relative paths, dot segments, alternate namespaces or aliases.
  if (resolved != requested || resolved.size() < root->size() ||
      CompareStringOrdinal(resolved.c_str(), static_cast<int>(root->size()), root->c_str(),
        static_cast<int>(root->size()), TRUE) != CSTR_EQUAL ||
      (resolved.size() > root->size() && resolved[root->size()] != L'\\')) return {};
  for (size_t start = root->size() + 1; start <= resolved.size();) {
    const auto end = resolved.find(L'\\', start);
    const auto component = resolved.substr(start, end == std::wstring::npos ? end : end - start);
    if (component.empty() || component == L"." || component == L".." ||
        component.back() == L'.' || component.back() == L' ' ||
        component.find_first_of(L"<>:\"/|?*") != std::wstring::npos) return {};
    for (wchar_t ch : component) if (ch < 32) return {};
    if (end == std::wstring::npos) break;
    start = end + 1;
  }
  return *root + resolved.substr(root->size());
}

// Hold each ordinary ancestor open (without delete sharing) until the final
// entry is opened. Never follow a junction/symlink inside the managed root.
// The extended local path also avoids DOS device-name interpretation.
HANDLE OpenPrivateStateEntry(const wchar_t* target, const char** reason) {
  std::wstring root;
  const std::wstring resolved = PrivateStateTarget(target, &root);
  if (resolved.empty()) { *reason = "target-outside-private-state"; return INVALID_HANDLE_VALUE; }
  struct Ancestors {
    std::vector<HANDLE> handles;
    ~Ancestors() { for (HANDLE handle : handles) CloseHandle(handle); }
  } ancestors;
  for (size_t end = root.size();; end = resolved.find(L'\\', end + 1)) {
    const bool final = end == std::wstring::npos || end == resolved.size();
    const std::wstring entry = L"\\\\?\\" + resolved.substr(0, end);
    HANDLE handle = CreateFileW(entry.c_str(), final ? READ_CONTROL | FILE_READ_ATTRIBUTES : FILE_READ_ATTRIBUTES,
      FILE_SHARE_READ | FILE_SHARE_WRITE | (final ? FILE_SHARE_DELETE : 0), nullptr, OPEN_EXISTING,
      FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
    if (handle == INVALID_HANDLE_VALUE) { *reason = "target-unavailable"; return handle; }
    if (final) return handle;
    ancestors.handles.push_back(handle);
    BY_HANDLE_FILE_INFORMATION info{};
    if (GetFileType(handle) != FILE_TYPE_DISK || !GetFileInformationByHandle(handle, &info) ||
        !(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) {
      *reason = "target-unavailable"; return INVALID_HANDLE_VALUE;
    }
    if (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) {
      *reason = "reparse-point"; return INVALID_HANDLE_VALUE;
    }
  }
}

// Read-only equivalent of the private-state PowerShell ACL verifier. No ACL
// mutations, elevation, shell invocation, path output or privilege grants.
const char* InspectPrivateStateAcl(const wchar_t* target, bool directory) {
  HANDLE token = nullptr;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return "owner-unresolved";
  DWORD tokenBytes = 0;
  GetTokenInformation(token, TokenUser, nullptr, 0, &tokenBytes);
  if (!tokenBytes || tokenBytes > 16384) { CloseHandle(token); return "owner-unresolved"; }
  std::vector<BYTE> tokenData(tokenBytes);
  const BOOL gotUser = GetTokenInformation(token, TokenUser, tokenData.data(), tokenBytes, &tokenBytes);
  CloseHandle(token);
  if (!gotUser) return "owner-unresolved";
  PSID user = reinterpret_cast<TOKEN_USER*>(tokenData.data())->User.Sid;
  alignas(DWORD) BYTE systemSid[SECURITY_MAX_SID_SIZE]{};
  DWORD systemBytes = sizeof(systemSid);
  if (!IsValidSid(user) || !CreateWellKnownSid(WinLocalSystemSid, nullptr, systemSid, &systemBytes)) return "owner-unresolved";
  // Open the actual entry without following a final reparse point, and read
  // attributes and its ACL from the same handle rather than resolving twice.
  const char* openReason = nullptr;
  HANDLE file = OpenPrivateStateEntry(target, &openReason);
  if (file == INVALID_HANDLE_VALUE) return openReason;
  PSECURITY_DESCRIPTOR descriptor = nullptr;
  const char* result = [&]() -> const char* {
    BY_HANDLE_FILE_INFORMATION info{};
    if (GetFileType(file) != FILE_TYPE_DISK || !GetFileInformationByHandle(file, &info)) return "target-unavailable";
    if (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) return "reparse-point";
    if (((info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0) != directory) return "type";
    PSID owner = nullptr;
    PACL dacl = nullptr;
    if (GetSecurityInfo(file, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
          &owner, nullptr, &dacl, nullptr, &descriptor) != ERROR_SUCCESS || !descriptor) return "acl-unverified";
    if (!owner || !IsValidSid(owner) || !EqualSid(owner, user)) return "owner";
    SECURITY_DESCRIPTOR_CONTROL control{};
    DWORD revision = 0;
    if (!GetSecurityDescriptorControl(descriptor, &control, &revision) || !(control & SE_DACL_PROTECTED)) return "inheritance";
    if (!dacl || !IsValidAcl(dacl)) return "acl-unverified";
    bool seenUser = false, seenSystem = false;
    for (DWORD i = 0; i < dacl->AceCount; ++i) {
      void* raw = nullptr;
      if (!GetAce(dacl, i, &raw) || !raw) return "acl-unverified";
      const auto* header = static_cast<const ACE_HEADER*>(raw);
      if (header->AceType != ACCESS_ALLOWED_ACE_TYPE) return "deny-or-unsupported-rule";
      if (header->AceFlags & INHERITED_ACE) return "inherited-rule";
      if (header->AceFlags & INHERIT_ONLY_ACE) return "inherit-only-rule";
      constexpr BYTE inheritance = CONTAINER_INHERIT_ACE | OBJECT_INHERIT_ACE;
      if (directory ? (header->AceFlags & inheritance) != inheritance : (header->AceFlags & inheritance) != 0)
        return directory ? "child-inheritance" : "file-inheritance";
      const auto* ace = static_cast<const ACCESS_ALLOWED_ACE*>(raw);
      constexpr size_t sidOffset = offsetof(ACCESS_ALLOWED_ACE, SidStart);
      if (header->AceSize < sidOffset + 8) return "acl-unverified";
      const auto* sidData = reinterpret_cast<const SID*>(&ace->SidStart);
      if (header->AceSize < sidOffset + GetSidLengthRequired(sidData->SubAuthorityCount)) return "acl-unverified";
      PSID sid = const_cast<DWORD*>(&ace->SidStart);
      if (!IsValidSid(sid)) return "acl-unverified";
      if ((ace->Mask & FILE_ALL_ACCESS) != FILE_ALL_ACCESS) return "insufficient-rights";
      if (EqualSid(sid, user)) seenUser = true;
      else if (EqualSid(sid, systemSid)) seenSystem = true;
      else return "foreign-principal";
    }
    return seenUser && seenSystem ? nullptr : "missing-owner-rule";
  }();
  if (descriptor) LocalFree(descriptor);
  CloseHandle(file);
  return result;
}

int VerifyPrivateStateAcl(int argc, wchar_t* argv[]) {
  if (argc != 4 || (std::wstring(argv[3]) != L"file" && std::wstring(argv[3]) != L"directory")) return 12;
  const char* reason = InspectPrivateStateAcl(argv[2], std::wstring(argv[3]) == L"directory");
  if (reason) std::cout << "{\"safe\":false,\"reason\":\"" << reason << "\"}\n";
  else std::cout << "{\"safe\":true,\"reason\":null}\n";
  return 0;
}

std::string EscapeJson(const std::string& value) {
  std::ostringstream out;
  for (unsigned char ch : value) {
    switch (ch) {
      case '\\': out << "\\\\"; break;
      case '"': out << "\\\""; break;
      case '\n': out << "\\n"; break;
      case '\r': out << "\\r"; break;
      case '\t': out << "\\t"; break;
      default:
        if (ch < 0x20) out << '?';
        else out << ch;
    }
  }
  return out.str();
}

std::string StringField(const std::string& json, const char* name) {
  const std::string key = std::string("\"") + name + "\"";
  auto pos = json.find(key);
  if (pos == std::string::npos) return {};
  pos = json.find(':', pos + key.size());
  if (pos == std::string::npos) return {};
  pos = json.find('"', pos + 1);
  if (pos == std::string::npos) return {};
  ++pos;
  std::string result;
  bool escaped = false;
  for (; pos < json.size(); ++pos) {
    const char ch = json[pos];
    if (escaped) {
      result.push_back(ch);
      escaped = false;
    } else if (ch == '\\') {
      escaped = true;
    } else if (ch == '"') {
      return result;
    } else {
      result.push_back(ch);
    }
  }
  return {};
}

bool UintField(const std::string& json, const char* name, uint32_t* value) {
  const std::string key = std::string("\"") + name + "\"";
  auto pos = json.find(key);
  if (pos == std::string::npos) return false;
  pos = json.find(':', pos + key.size());
  if (pos == std::string::npos) return false;
  ++pos;
  while (pos < json.size() && (json[pos] == ' ' || json[pos] == '\t')) ++pos;
  uint64_t parsed = 0;
  bool any = false;
  while (pos < json.size() && json[pos] >= '0' && json[pos] <= '9') {
    any = true;
    parsed = parsed * 10 + static_cast<unsigned>(json[pos] - '0');
    if (parsed > 0xffffffffULL) return false;
    ++pos;
  }
  if (!any) return false;
  *value = static_cast<uint32_t>(parsed);
  return true;
}

void Reply(const std::string& json) {
  std::cout << json << '\n';
  std::cout.flush();
}

std::string ErrorText(const char* operation, DWORD code) {
  std::ostringstream out;
  out << operation << " failed with Win32 error " << code << ".";
  return out.str();
}

bool QueryActiveProcesses(HANDLE job, DWORD* active, std::string* error) {
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION info{};
  if (!QueryInformationJobObject(job, JobObjectBasicAccountingInformation, &info, sizeof(info), nullptr)) {
    *error = ErrorText("QueryInformationJobObject", GetLastError());
    return false;
  }
  *active = info.ActiveProcesses;
  return true;
}

void ErrorReply(const std::string& id, const std::string& error) {
  Reply("{\"ok\":false,\"id\":\"" + EscapeJson(id) + "\",\"error\":\"" + EscapeJson(error) + "\"}");
}

void SuccessReply(const std::string& id, DWORD active) {
  Reply("{\"ok\":true,\"id\":\"" + EscapeJson(id) + "\",\"activeProcesses\":" + std::to_string(active) + "}");
}

std::wstring QuoteWindowsArg(const std::wstring& value) {
  if (!value.empty() && value.find_first_of(L" \t\n\v\"") == std::wstring::npos) return value;
  std::wstring result = L"\"";
  size_t slashes = 0;
  for (wchar_t ch : value) {
    if (ch == L'\\') { ++slashes; continue; }
    if (ch == L'"') { result.append(slashes * 2 + 1, L'\\'); result.push_back(ch); slashes = 0; continue; }
    result.append(slashes, L'\\');
    slashes = 0;
    result.push_back(ch);
  }
  result.append(slashes * 2, L'\\');
  result.push_back(L'"');
  return result;
}

// An explicit path is an intentional caller choice. Bare executable names
// never search the project's working directory implicitly.
bool AbsoluteGateDirectory(const std::wstring& value) {
  return (value.size() >= 3 && iswalpha(value[0]) && value[1] == L':' &&
          (value[2] == L'\\' || value[2] == L'/')) ||
         (value.size() >= 3 && value[0] == L'\\' && value[1] == L'\\');
}

std::wstring ResolveGateCommand(const std::wstring& input) {
  if (input.empty() || input.find_first_of(L"\r\n\"") != std::wstring::npos) return {};
  const bool explicitPath = input.find_first_of(L"\\/:") != std::wstring::npos;
  std::wstring searchPath;
  auto appendDirectory = [&](std::wstring directory) {
    const auto first = directory.find_first_not_of(L" \t");
    if (first == std::wstring::npos) return;
    directory = directory.substr(first, directory.find_last_not_of(L" \t") - first + 1);
    if (directory.size() >= 2 && directory.front() == L'"' && directory.back() == L'"')
      directory = directory.substr(1, directory.size() - 2);
    if (!AbsoluteGateDirectory(directory) || directory.find_first_of(L"\"\r\n;") != std::wstring::npos) return;
    if (!searchPath.empty()) searchPath += L';';
    searchPath += directory;
  };
  if (!explicitPath) {
    wchar_t systemDir[MAX_PATH]{};
    UINT length = GetSystemDirectoryW(systemDir, MAX_PATH);
    if (length && length < MAX_PATH) appendDirectory(systemDir);
    length = GetWindowsDirectoryW(systemDir, MAX_PATH);
    if (length && length < MAX_PATH) appendDirectory(systemDir);
    const DWORD required = GetEnvironmentVariableW(L"PATH", nullptr, 0);
    if (required && required <= 32768) {
      std::wstring environment(required, L'\0');
      const DWORD count = GetEnvironmentVariableW(L"PATH", environment.data(), required);
      if (count && count < required) {
        environment.resize(count);
        std::wstringstream entries(environment);
        std::wstring directory;
        while (std::getline(entries, directory, L';')) appendDirectory(directory);
      }
    }
    if (searchPath.empty()) return {};
  }
  // Prefer Windows executable/script suffixes for bare names. Node ships
  // both a POSIX npm shim and npm.cmd; the former is not a Windows image.
  const auto dot = input.find_last_of(L'.');
  const auto slash = input.find_last_of(L"\\/");
  std::wstring suffix = dot != std::wstring::npos && (slash == std::wstring::npos || dot > slash) ? input.substr(dot) : L"";
  for (auto& ch : suffix) ch = static_cast<wchar_t>(towlower(ch));
  const bool knownSuffix = suffix == L".exe" || suffix == L".cmd" || suffix == L".bat" || suffix == L".com";
  const std::vector<std::wstring> extensions = knownSuffix ? std::vector<std::wstring>{L""}
    : std::vector<std::wstring>{L".exe", L".cmd", L".bat", L".com", L""};
  for (const auto& ext : extensions) {
    std::wstring result(32768, L'\0');
    DWORD length = 0;
    if (explicitPath) {
      // Normalize a deliberately supplied project-relative or absolute path.
      // Do not resolve a drive-relative alias against hidden per-drive CWD.
      if (input.size() >= 2 && input[1] == L':' && !AbsoluteGateDirectory(input)) return {};
      const std::wstring candidate = input + ext;
      length = GetFullPathNameW(candidate.c_str(), static_cast<DWORD>(result.size()), result.data(), nullptr);
    } else {
      const std::wstring candidate = input + ext;
      length = SearchPathW(searchPath.c_str(), candidate.c_str(), nullptr,
                           static_cast<DWORD>(result.size()), result.data(), nullptr);
    }
    if (length && length < result.size()) {
      result.resize(length);
      DWORD attributes = GetFileAttributesW(result.c_str());
      if (attributes != INVALID_FILE_ATTRIBUTES && !(attributes & FILE_ATTRIBUTE_DIRECTORY)) return result;
    }
  }
  return {};
}

// On Windows 11 24H2+ the OS can allocate a real inheritable console with
// NO WINDOW. This avoids Windows Terminal's visible delegation for descendants
// of GUI services, while allowing Windows PowerShell 5.1's native dispatcher
// to inherit a console. Keep the existing redirected stdio handles intact.
bool EnsureInheritedWindowlessConsole() {
  if (GetConsoleWindow() != nullptr) return true;
  const HMODULE kernel = GetModuleHandleW(L"kernel32.dll");
  if (!kernel) return false;
  struct Options {
    DWORD mode;
    BOOL useShowWindow;
    WORD showWindow;
  };
  using Allocate = HRESULT (WINAPI*)(const Options*, DWORD*);
  const auto allocate = reinterpret_cast<Allocate>(
      GetProcAddress(kernel, "AllocConsoleWithOptions"));
  if (!allocate) return false;  // Old Windows: use previous CREATE_NO_WINDOW path.
  const HANDLE saved[3] = {
    GetStdHandle(STD_INPUT_HANDLE),
    GetStdHandle(STD_OUTPUT_HANDLE),
    GetStdHandle(STD_ERROR_HANDLE)
  };
  const Options options{2, FALSE, 0};  // ALLOC_CONSOLE_MODE_NO_WINDOW
  DWORD result = 0;
  const HRESULT hr = allocate(&options, &result);
  for (DWORD i = 0; i < 3; ++i) {
    const DWORD kind = i == 0 ? STD_INPUT_HANDLE
                     : i == 1 ? STD_OUTPUT_HANDLE : STD_ERROR_HANDLE;
    if (saved[i] && saved[i] != INVALID_HANDLE_VALUE) {
      SetStdHandle(kind, saved[i]);
    }
  }
  return SUCCEEDED(hr) && (result == 1 || result == 2);
}

// Read exactly the gate token. Buffered console/CRT reads could consume
// protocol bytes from the pipe inherited by the child.
bool ReadStdioGateSignal() {
  const char token[] = "EQUINOX_GO";
  HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
  auto readByte = [&](char& byte) {
    DWORD read{};
    return ReadFile(input, &byte, 1, &read, nullptr) && read == 1;
  };
  char byte{};
  for (size_t i = 0; i < sizeof(token) - 1; ++i) {
    if (!readByte(byte) || byte != token[i]) return false;
  }
  if (!readByte(byte)) return false;
  if (byte == '\r' && !readByte(byte)) return false;
  return byte == '\n';
}

// Store/MSIX PowerShell launches descendants outside its package by default,
// which also discards the inherited Job Object. Keep the policy specific to
// the standard execution alias and the Microsoft.PowerShell package path;
// ordinary unpackaged PowerShell and other native tools retain their semantics.
bool IsPackagedPowerShell(const std::wstring& executable) {
  std::wstring normalized = executable;
  const DWORD required = GetLongPathNameW(executable.c_str(), nullptr, 0);
  if (required > 0 && required <= 32768) {
    std::wstring expanded(required, L'\0');
    const DWORD written = GetLongPathNameW(executable.c_str(), expanded.data(), required);
    if (written > 0 && written < required) {
      expanded.resize(written);
      normalized.swap(expanded);
    }
  }
  for (auto& ch : normalized) {
    ch = ch == L'/' ? L'\\' : static_cast<wchar_t>(towlower(ch));
  }
  const std::wstring marker = L"\\windowsapps\\";
  const auto position = normalized.rfind(marker);
  if (position == std::wstring::npos) return false;
  const std::wstring relative = normalized.substr(position + marker.size());
  if (relative == L"pwsh.exe") return true;
  const auto separator = relative.find(L'\\');
  return separator != std::wstring::npos &&
    relative.rfind(L"microsoft.powershell_", 0) == 0 &&
    relative.substr(separator + 1) == L"pwsh.exe";
}

// The GUI-subsystem helper is assigned to the Job Object before it receives GO.
// Preserve the inherited job across the launch without a visible console.
int RunOwnedProcessGate(int argc, wchar_t* argv[], bool runtimeGate = false, bool stdioGate = false) {
  if (argc < 3) return 127;
  if (stdioGate) {
    if (!ReadStdioGateSignal()) return 125;
  } else {
    std::string signal;
    if (!std::getline(std::cin, signal)) return 125;
    if (!signal.empty() && signal.back() == '\r') signal.pop_back();
    if (signal != "EQUINOX_GO") return 125;
  }
  std::wstring command = stdioGate ? argv[2] : ResolveGateCommand(argv[2]);
  if (command.empty()) { std::cerr << "Native gate executable not found.\n"; return 127; }
  auto dot = command.find_last_of(L'.');
  std::wstring extension = dot == std::wstring::npos ? L"" : command.substr(dot);
  for (auto& ch : extension) ch = static_cast<wchar_t>(towlower(ch));
  if (stdioGate && (extension != L".exe" || !AbsoluteGateDirectory(command))) return 127;
  const bool batch = extension == L".cmd" || extension == L".bat";
  std::wstring line;
  std::wstring application = command;
  if (batch) {
    if (command.find_first_of(L"\r\n\"%!^") != std::wstring::npos) {
      std::cerr << "Resolved Windows batch path contains unsupported CMD expansion or quoting characters.\n";
      return 127;
    }
    for (int i = 2; i < argc; ++i) {
      if (std::wstring(argv[i]).find_first_of(L"\r\n\"%!^") != std::wstring::npos) {
        std::cerr << "Windows batch argument contains unsupported CMD expansion or quoting characters.\n";
        return 127;
      }
    }
    wchar_t systemDir[MAX_PATH]{};
    const UINT length = GetSystemDirectoryW(systemDir, MAX_PATH);
    if (!length || length >= MAX_PATH) return 127;
    const std::wstring shell = std::wstring(systemDir) + L"\\cmd.exe";
    application = shell;
    line = QuoteWindowsArg(shell) + L" /d /v:off /s /c \"\"" + command + L"\"";
    for (int i = 3; i < argc; ++i) line += L" \"" + std::wstring(argv[i]) + L"\"";
    line += L"\"";
  } else {
    line = QuoteWindowsArg(command);
    for (int i = 3; i < argc; ++i) line += L" " + QuoteWindowsArg(argv[i]);
  }

  HANDLE current = GetCurrentProcess();
  HANDLE streams[2]{};
  HANDLE inherited[2] = { GetStdHandle(STD_OUTPUT_HANDLE), GetStdHandle(STD_ERROR_HANDLE) };
  for (int i = 0; i < 2; ++i) {
    if (!inherited[i] || inherited[i] == INVALID_HANDLE_VALUE ||
        !DuplicateHandle(current, inherited[i], current, &streams[i], 0, TRUE, DUPLICATE_SAME_ACCESS)) {
      std::cerr << "Native gate pipe inheritance failed.\n";
      for (HANDLE handle : streams) if (handle) CloseHandle(handle);
      return 127;
    }
  }
  SECURITY_ATTRIBUTES security{sizeof(SECURITY_ATTRIBUTES), nullptr, TRUE};
  HANDLE input = INVALID_HANDLE_VALUE;
  if (stdioGate) {
    if (!DuplicateHandle(current, GetStdHandle(STD_INPUT_HANDLE), current, &input, 0, TRUE, DUPLICATE_SAME_ACCESS))
      input = INVALID_HANDLE_VALUE;
  } else {
    input = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE,
                        &security, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  }
  if (input == INVALID_HANDLE_VALUE || !input) {
    std::cerr << "Native gate cannot open stdin.\n";
    for (HANDLE handle : streams) if (handle) CloseHandle(handle);
    return 127;
  }
  HANDLE allowedHandles[] = { input, streams[0], streams[1] };
  const bool packagedPowerShell = IsPackagedPowerShell(application);
  const DWORD attributeCount = packagedPowerShell ? 2 : 1;
  DWORD desktopPolicy = PROCESS_CREATION_DESKTOP_APP_BREAKAWAY_DISABLE_PROCESS_TREE;
  SIZE_T attributeBytes = 0;
  InitializeProcThreadAttributeList(nullptr, attributeCount, 0, &attributeBytes);
  std::vector<std::uint8_t> storage(attributeBytes);
  auto* attributes = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(storage.data());
  const bool initialized = attributeBytes && InitializeProcThreadAttributeList(attributes, attributeCount, 0, &attributeBytes);
  if (!initialized || !UpdateProcThreadAttribute(attributes, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
      allowedHandles, sizeof(allowedHandles), nullptr, nullptr)) {
    const DWORD error = GetLastError();
    if (initialized) DeleteProcThreadAttributeList(attributes);
    CloseHandle(input);
    for (HANDLE handle : streams) CloseHandle(handle);
    std::cerr << ErrorText("Native gate handle allowlist", error) << "\n";
    return 127;
  }
  // The documented policy retains the package environment in descendants,
  // preserving their job inheritance. Never fall back to an unowned launch.
  if (packagedPowerShell && !UpdateProcThreadAttribute(attributes, 0,
      PROC_THREAD_ATTRIBUTE_DESKTOP_APP_POLICY, &desktopPolicy, sizeof(desktopPolicy), nullptr, nullptr)) {
    const DWORD error = GetLastError();
    DeleteProcThreadAttributeList(attributes);
    CloseHandle(input);
    for (HANDLE handle : streams) CloseHandle(handle);
    std::cerr << ErrorText("MSIX PowerShell descendant ownership policy", error) << "\n";
    return 127;
  }
  // MSIX activation may put the shell in its package job instead of the
  // gate's inherited job. Do not add the shared package container to our
  // job with PROC_THREAD_ATTRIBUTE_JOB_LIST: other package processes could
  // then be terminated too. Admit the suspended shell to a fresh, private
  // kill-on-close job after activation, before executing its command.
  HANDLE packageJob = nullptr;
  if (packagedPowerShell) {
    packageJob = CreateJobObjectW(nullptr, nullptr);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    limits.BasicLimitInformation.LimitFlags = kKillOnJobClose;
    if (!packageJob || !SetInformationJobObject(packageJob, JobObjectExtendedLimitInformation, &limits, sizeof(limits))) {
      const DWORD error = GetLastError();
      if (packageJob) CloseHandle(packageJob);
      DeleteProcThreadAttributeList(attributes);
      CloseHandle(input);
      for (HANDLE handle : streams) CloseHandle(handle);
      std::cerr << ErrorText("MSIX PowerShell private job", error) << "\n";
      return 127;
    }
  }
  STARTUPINFOEXW startup{};
  startup.StartupInfo.cb = sizeof(startup);
  startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
  startup.StartupInfo.wShowWindow = SW_HIDE;
  startup.StartupInfo.hStdInput = input;
  startup.StartupInfo.hStdOutput = streams[0];
  startup.StartupInfo.hStdError = streams[1];
  startup.lpAttributeList = attributes;
  // A child of the new windowless console inherits its console session.
  // CREATE_NO_WINDOW would explicitly detach it and break native PS5 calls.
  // Unsupported Windows builds retain the previous no-window fallback.
  const DWORD creationFlags = (EnsureInheritedWindowlessConsole() ? 0 : CREATE_NO_WINDOW) |
                              (packageJob ? CREATE_SUSPENDED : 0);
  PROCESS_INFORMATION child{};
  const BOOL created = CreateProcessW(application.c_str(), line.data(), nullptr, nullptr, TRUE,
                                      creationFlags | EXTENDED_STARTUPINFO_PRESENT, nullptr, nullptr, &startup.StartupInfo, &child);
  DWORD createError = created ? ERROR_SUCCESS : GetLastError();
  DeleteProcThreadAttributeList(attributes);
  CloseHandle(input);
  for (HANDLE handle : streams) CloseHandle(handle);
  if (!created) {
    if (packageJob) CloseHandle(packageJob);
    std::cerr << ErrorText("CreateProcessW", createError) << "\n";
    return 127;
  }
  if (packageJob) {
    const BOOL assigned = AssignProcessToJobObject(packageJob, child.hProcess);
    if (!assigned || ResumeThread(child.hThread) == static_cast<DWORD>(-1)) {
      const DWORD error = GetLastError();
      // A failed admission never executes the requested command.
      TerminateProcess(child.hProcess, 127);
      CloseHandle(packageJob);
      WaitForSingleObject(child.hProcess, 5000);
      CloseHandle(child.hThread);
      CloseHandle(child.hProcess);
      std::cerr << ErrorText("MSIX PowerShell private job admission", error) << "\n";
      return 127;
    }
  }
  CloseHandle(child.hThread);
  // The desktop owner waits for this exact marker after assigning the gate
  // to its Job Object and releasing GO. No extra Node bootstrap process.
  if (runtimeGate) std::cout << "EQUINOX_RUNTIME_CHILD_STARTED\n" << std::flush;
  DWORD exitCode = 127;
  const DWORD waited = WaitForSingleObject(child.hProcess, INFINITE);
  if (waited != WAIT_OBJECT_0 || !GetExitCodeProcess(child.hProcess, &exitCode)) {
    std::cerr << "Native gate wait failed.\n";
    exitCode = 127;
  }
  CloseHandle(child.hProcess);
  if (packageJob) {
    // Keep the gate and its exclusive job handle alive for descendants
    // that outlive the shell, just as for ordinary managed processes.
    // Terminating the outer gate closes this non-inherited handle.
    for (;;) {
      DWORD active = 0;
      std::string error;
      if (!QueryActiveProcesses(packageJob, &active, &error)) {
        std::cerr << error << "\n";
        exitCode = 127;
        break;
      }
      if (!active) break;
      Sleep(250);
    }
    CloseHandle(packageJob);
  }
  return static_cast<int>(exitCode);
}

}  // namespace

int wmain(int argc, wchar_t* argv[]) {
  if (argc == 2 && std::wstring(argv[1]) == L"--shell-control") ExitProcess(equinox_shell_control::Run());
  if (argc >= 2 && std::wstring(argv[1]) == L"--owned-process-gate") return RunOwnedProcessGate(argc, argv);
  if (argc >= 2 && std::wstring(argv[1]) == L"--owned-runtime-gate") return RunOwnedProcessGate(argc, argv, true);
  if (argc >= 2 && std::wstring(argv[1]) == L"--owned-stdio-gate") return RunOwnedProcessGate(argc, argv, false, true);
  if (argc >= 2 && std::wstring(argv[1]) == L"--verify-private-state") return VerifyPrivateStateAcl(argc, argv);
  if (argc != 1) return 12;
  HANDLE job = CreateJobObjectW(nullptr, nullptr);
  if (!job) {
    std::cerr << ErrorText("CreateJobObject", GetLastError()) << std::endl;
    return 10;
  }

  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags = kKillOnJobClose;
  if (!SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof(limits))) {
    std::cerr << ErrorText("SetInformationJobObject", GetLastError()) << std::endl;
    CloseHandle(job);
    return 11;
  }

  Reply("{\"ok\":true,\"ready\":true}");
  std::string line;
  while (std::getline(std::cin, line)) {
    const std::string id = StringField(line, "id");
    const std::string op = StringField(line, "op");
    if (id.empty() || op.empty()) {
      ErrorReply(id, "invalid job-object request");
      continue;
    }

    if (op == "assign") {
      uint32_t pid = 0;
      if (!UintField(line, "pid", &pid) || pid == 0) {
        ErrorReply(id, "assign requires a positive pid");
        continue;
      }
      HANDLE process = OpenProcess(PROCESS_TERMINATE | PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION,
                                   FALSE, pid);
      if (!process) {
        ErrorReply(id, ErrorText("OpenProcess", GetLastError()));
        continue;
      }
      const BOOL assigned = AssignProcessToJobObject(job, process);
      const DWORD assignError = assigned ? ERROR_SUCCESS : GetLastError();
      CloseHandle(process);
      if (!assigned) {
        ErrorReply(id, ErrorText("AssignProcessToJobObject", assignError));
        continue;
      }
      DWORD active = 0;
      std::string error;
      if (!QueryActiveProcesses(job, &active, &error)) ErrorReply(id, error);
      else SuccessReply(id, active);
      continue;
    }

    if (op == "status") {
      DWORD active = 0;
      std::string error;
      if (!QueryActiveProcesses(job, &active, &error)) ErrorReply(id, error);
      else SuccessReply(id, active);
      continue;
    }

    if (op == "terminate") {
      uint32_t exitCode = 0;
      if (!UintField(line, "exitCode", &exitCode)) {
        ErrorReply(id, "terminate requires an exit code");
        continue;
      }
      if (!TerminateJobObject(job, exitCode)) {
        ErrorReply(id, ErrorText("TerminateJobObject", GetLastError()));
        continue;
      }
      DWORD active = 0;
      std::string error;
      if (!QueryActiveProcesses(job, &active, &error)) ErrorReply(id, error);
      else SuccessReply(id, active);
      continue;
    }

    if (op == "close") {
      CloseHandle(job);
      job = nullptr;
      Reply("{\"ok\":true,\"id\":\"" + EscapeJson(id) + "\",\"closed\":true}");
      return 0;
    }

    ErrorReply(id, "unsupported job-object operation");
  }

  if (job) CloseHandle(job);
  return 0;
}
