using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace EquinoxLocal.Guardian;

internal static partial class Program
{
    private const int MaxNativeFingerprintEntries = 20_000;
    private const long MaxNativeFingerprintBytes = 2L * 1024 * 1024 * 1024;
    private const string NativeFingerprintDomain = "equinox-local-native-state-v1\0";

    // Match Node.js's Windows stat.mode & 0o777. Windows libuv exposes
    // 0666 for ordinary files/directories and 0444 for readonly entries.
    private static int WindowsNodeMode(FileAttributes attributes) =>
        (attributes & FileAttributes.ReadOnly) != 0 ? 292 : 438;

    // Node's native-state-v1 producer sorts by `localeCompare(..., "en")`
    // using ICU. Windows CompareStringEx uses NLS and differs on punctuation
    // (103 reversed pairs in a real 5,637-entry installed release). Modern
    // .NET on Windows uses ICU when invariant globalization is disabled.
    // Fail closed if the host forces legacy collation or has no ICU locale.
    private static readonly CompareInfo FingerprintCollation = CultureInfo.GetCultureInfo("en").CompareInfo;

    private static int CompareFingerprintNames(string first, string second) =>
        FingerprintCollation.Compare(first, second, CompareOptions.None);

    private sealed record NativeFingerprintRow(string Type, string Relative, int Mode, long Bytes, string? Sha256);
    private sealed record NativeFingerprintResult(string Sha256, int Entries, long Bytes);

    private static NativeFingerprintResult BuildNativeFingerprint(List<NativeFingerprintRow> rows, int entries, long totalBytes)
    {
        rows.Sort((a, b) => CompareFingerprintNames(a.Relative, b.Relative));
        using var digest = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        void Add(string value) => digest.AppendData(Encoding.UTF8.GetBytes(value));
        Add(NativeFingerprintDomain);
        foreach (var row in rows)
        {
            Add($"{row.Type}\0{row.Relative}\0{row.Mode}\0");
            if (row.Type == "file") Add($"{row.Bytes}\0{row.Sha256}\0");
        }
        return new NativeFingerprintResult(Convert.ToHexStringLower(digest.GetHashAndReset()), entries, totalBytes);
    }
}
