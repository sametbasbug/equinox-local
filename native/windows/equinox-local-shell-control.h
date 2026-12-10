#pragma once

#include <windows.h>
#include <sddl.h>
#include <atomic>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

// Private stdio ABI for --shell-control (UTF-8/ASCII, one line per message):
// stdout: {"event":"ready"} | {"event":"duplicate"} |
//         {"event":"error","code":<Win32 code>}
// stdout request: {"event":"request","id":"<decimal>","command":"<wire command>"}
// stdin (uninstall only): ack:<id>:ok\n or ack:<id>:error\n
// Client pipe: ok/error reply, received receipt, confirmed reply, then close.
// stdout after the client has read its uninstall reply:
//         {"event":"acknowledged","id":"<decimal>","ok":true|false}
// Electron must launch/validate its uninstall handoff BEFORE ack:...:ok, and
// keep itself and these stdio pipes alive until acknowledged before teardown.
// Reopen/restart/shutdown have no ack. Unknown commands are never forwarded.
// stdin EOF or "close\n" ends the helper. Use dedicated, non-inherited parent
// pipe ends (never share stdin with another child). No detached helper launch.
namespace equinox_shell_control {
constexpr wchar_t kMutex[] = L"Local\\EquinoxLocal.WindowsShell.SingleInstance";
constexpr wchar_t kPipe[] = L"\\\\.\\pipe\\EquinoxLocal.WindowsShell.Reopen";
static std::atomic<ULONGLONG> deadline{0};
static PTP_TIMER outputWatchdog = nullptr;
static HANDLE ackEvent = nullptr;
static SRWLOCK ackLock = SRWLOCK_INIT;
static std::string pendingId;
static int ack = 0;

inline VOID CALLBACK WatchOutput(PTP_CALLBACK_INSTANCE, void*, PTP_TIMER) {
  const auto expires = deadline.load();
  if (expires && GetTickCount64() >= expires) ExitProcess(21);
}

inline void Emit(const std::string& line) {
  deadline.store(GetTickCount64() + 4000);
  if (outputWatchdog) {
    ULARGE_INTEGER ticks{};
    ticks.QuadPart = static_cast<ULONGLONG>(-40000000LL);
    FILETIME due{ticks.LowPart, ticks.HighPart};
    SetThreadpoolTimer(outputWatchdog, &due, 500, 0);
  }
  std::cout << line << '\n' << std::flush;
  if (!std::cout) ExitProcess(21);
  deadline.store(0);
  if (outputWatchdog) SetThreadpoolTimer(outputWatchdog, nullptr, 0, 0);
}

// Block on the parent-owned input rather than polling an idle pipe 100Hz.
// Only a dead parent or broken stdout is process-fatal, not a remote client.
inline DWORD WINAPI WatchInput(void*) {
  const HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
  std::string line;
  for (;;) {
    char ch = 0;
    DWORD count = 0;
    if (!ReadFile(input, &ch, 1, &count, nullptr) || count != 1) ExitProcess(0);
    if (ch != '\n') {
      if (line.size() >= 96) ExitProcess(21);
      line += ch;
      continue;
    }
    if (!line.empty() && line.back() == '\r') line.pop_back();
    if (line == "close") ExitProcess(0);
    AcquireSRWLockExclusive(&ackLock);
    if (!pendingId.empty() && ack == 0) {
      if (line == "ack:" + pendingId + ":ok") ack = 1;
      else if (line == "ack:" + pendingId + ":error") ack = -1;
      if (ack) SetEvent(ackEvent);
    }
    ReleaseSRWLockExclusive(&ackLock);
    line.clear();
  }
}

// Cancel only this client's overlapped operation on timeout. Keep the
// OVERLAPPED storage alive until cancellation/completion has been observed.
inline bool CompleteIo(HANDLE pipe, OVERLAPPED& operation, DWORD timeout, DWORD& count) {
  if (WaitForSingleObject(operation.hEvent, timeout) != WAIT_OBJECT_0) {
    CancelIoEx(pipe, &operation);
    GetOverlappedResult(pipe, &operation, &count, TRUE);
    return false;
  }
  return GetOverlappedResult(pipe, &operation, &count, FALSE) != FALSE;
}

inline bool ReadLine(HANDLE pipe, HANDLE event, std::string& line, DWORD timeout) {
  const auto expires = GetTickCount64() + timeout;
  while (line.size() <= 128) {
    const auto now = GetTickCount64();
    if (now >= expires) return false;
    OVERLAPPED operation{};
    operation.hEvent = event;
    ResetEvent(event);
    char ch = 0;
    DWORD count = 0;
    if (!ReadFile(pipe, &ch, 1, &count, &operation)) {
      if (GetLastError() != ERROR_IO_PENDING ||
          !CompleteIo(pipe, operation, static_cast<DWORD>(expires - now), count)) return false;
    }
    if (count != 1) return false;
    if (ch == '\n') return true;
    line += ch;
  }
  return false;
}

inline bool WriteReply(HANDLE pipe, HANDLE event, const std::string& reply) {
  OVERLAPPED operation{};
  operation.hEvent = event;
  ResetEvent(event);
  DWORD written = 0;
  if (!WriteFile(pipe, reply.data(), static_cast<DWORD>(reply.size()), &written, &operation)) {
    if (GetLastError() != ERROR_IO_PENDING || !CompleteIo(pipe, operation, 3000, written)) return false;
  }
  return written == reply.size();
}

inline int Failure(DWORD code) {
  Emit("{\"event\":\"error\",\"code\":" + std::to_string(code) + "}");
  return 21;
}

inline int Run() {
  outputWatchdog = CreateThreadpoolTimer(WatchOutput, nullptr, nullptr);
  ackEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  if (!outputWatchdog || !ackEvent) return 21;
  // Anonymous redirected pipes are required, not console/file stdin.
  DWORD available = 0;
  if (!PeekNamedPipe(GetStdHandle(STD_INPUT_HANDLE), nullptr, 0, nullptr, &available, nullptr))
    return Failure(ERROR_INVALID_HANDLE);
  HANDLE watcher = CreateThread(nullptr, 0, WatchInput, nullptr, 0, nullptr);
  if (!watcher) return Failure(GetLastError());
  CloseHandle(watcher);

  HANDLE token = nullptr;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return Failure(GetLastError());
  DWORD bytes = 0;
  GetTokenInformation(token, TokenUser, nullptr, 0, &bytes);
  if (bytes < sizeof(TOKEN_USER) || bytes > 16384) {
    CloseHandle(token); return Failure(ERROR_INVALID_DATA);
  }
  std::vector<BYTE> user(bytes);
  if (!GetTokenInformation(token, TokenUser, user.data(), bytes, &bytes)) {
    DWORD error = GetLastError(); CloseHandle(token); return Failure(error);
  }
  CloseHandle(token);
  LPWSTR sid = nullptr;
  if (!ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(user.data())->User.Sid, &sid))
    return Failure(GetLastError());
  // Protected DACL: only the current token's user, no Everyone/admin grants.
  const std::wstring sddl = L"D:P(A;;GA;;;" + std::wstring(sid) + L")";
  LocalFree(sid);
  PSECURITY_DESCRIPTOR descriptor = nullptr;
  if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1, &descriptor, nullptr))
    return Failure(GetLastError());
  SECURITY_ATTRIBUTES security{sizeof(SECURITY_ATTRIBUTES), descriptor, FALSE};
  HANDLE mutex = CreateMutexW(&security, FALSE, kMutex);
  if (!mutex) {
    DWORD error = GetLastError(); LocalFree(descriptor); return Failure(error);
  }
  const DWORD waited = WaitForSingleObject(mutex, 0);
  if (waited != WAIT_OBJECT_0 && waited != WAIT_ABANDONED) {
    const DWORD error = waited == WAIT_FAILED ? GetLastError() : ERROR_SUCCESS;
    CloseHandle(mutex); LocalFree(descriptor);
    if (error) return Failure(error);
    Emit("{\"event\":\"duplicate\"}"); return 20;
  }
  // First-instance prevents silently joining a pre-created/spoofed pipe.
  HANDLE pipe = CreateNamedPipeW(kPipe, PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE | FILE_FLAG_OVERLAPPED,
    PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
    1, 512, 512, 0, &security);
  DWORD error = pipe == INVALID_HANDLE_VALUE ? GetLastError() : ERROR_SUCCESS;
  LocalFree(descriptor);
  if (error) { ReleaseMutex(mutex); CloseHandle(mutex); return Failure(error); }
  HANDLE pipeEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  if (!pipeEvent) {
    error = GetLastError(); CloseHandle(pipe); ReleaseMutex(mutex); CloseHandle(mutex);
    return Failure(error);
  }
  Emit("{\"event\":\"ready\"}");
  uint64_t sequence = 0;
  for (;;) {
    OVERLAPPED connection{};
    connection.hEvent = pipeEvent;
    ResetEvent(pipeEvent);
    const BOOL connected = ConnectNamedPipe(pipe, &connection);
    const DWORD connectionError = connected ? ERROR_SUCCESS : GetLastError();
    if (!connected && connectionError != ERROR_PIPE_CONNECTED) {
      DWORD ignored = 0;
      if (connectionError == ERROR_IO_PENDING) {
        if (!CompleteIo(pipe, connection, INFINITE, ignored)) {
          DisconnectNamedPipe(pipe); continue;
        }
      } else if (connectionError == ERROR_NO_DATA) {
        DisconnectNamedPipe(pipe); continue;
      } else { error = connectionError; break; }
    }
    std::string command;
    const bool complete = ReadLine(pipe, pipeEvent, command, 3000);
    if (!command.empty() && command.back() == '\r') command.pop_back();
    // The old StreamReader accepts a UTF-8 BOM and Windows CRLF writers.
    if (command.compare(0, 3, "\xEF\xBB\xBF") == 0) command.erase(0, 3);
    const bool uninstall = command == "uninstall:preserve-user-data" || command == "uninstall:remove-user-data";
    const bool allowed = uninstall || command == "reopen" || command == "restart-runtime" || command == "shutdown-for-update";
    if (complete && allowed) {
      const std::string id = std::to_string(++sequence);
      if (uninstall) {
        AcquireSRWLockExclusive(&ackLock);
        pendingId = id; ack = 0; ResetEvent(ackEvent);
        ReleaseSRWLockExclusive(&ackLock);
      }
      Emit("{\"event\":\"request\",\"id\":\"" + id + "\",\"command\":\"" + command + "\"}");
      if (uninstall) {
        // Two bounded ACL calls, an executable copy and cold Node startup
        // share this preparation window. The outer IPC deadline is longer.
        WaitForSingleObject(ackEvent, 120000);
        AcquireSRWLockExclusive(&ackLock);
        const int result = ack;
        pendingId.clear();
        ReleaseSRWLockExclusive(&ackLock);
        const std::string response = result == 1 ? "ok\n" : "error:Electron refused or timed out\n";
        // An explicit receipt replaces FlushFileBuffers, which can block
        // forever on a client that never reads. Never authorize on timeout.
        std::string receipt;
        const bool delivered = WriteReply(pipe, pipeEvent, response) &&
          ReadLine(pipe, pipeEvent, receipt, 3000) && receipt == "received";
        if (delivered && WriteReply(pipe, pipeEvent, "confirmed\n")) {
          // Give the client time to consume confirmation before disconnect.
          // Its close (or this per-client timeout) cannot kill the daemon.
          std::string ignored;
          ReadLine(pipe, pipeEvent, ignored, 3000);
        }
        Emit("{\"event\":\"acknowledged\",\"id\":\"" + id + "\",\"ok\":" + (delivered && result == 1 ? "true}" : "false}"));
      }
    }
    DisconnectNamedPipe(pipe);
  }
  CloseHandle(pipeEvent);
  CloseHandle(pipe);
  ReleaseMutex(mutex);
  CloseHandle(mutex);
  return Failure(error);
}
}  // namespace equinox_shell_control
