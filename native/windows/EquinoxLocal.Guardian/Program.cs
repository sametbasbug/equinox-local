using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace EquinoxLocal.Guardian;

/// <summary>Independent read-only verifier of the installed signed Main release.</summary>
internal static partial class Program
{
    private static readonly StringComparer Compare = StringComparer.OrdinalIgnoreCase;
    private static readonly Regex SourceShaPattern = new(@"\A[a-f0-9]{40}\z", RegexOptions.CultureInvariant);
    private static readonly Regex DigestPattern = new(@"\A[a-f0-9]{64}\z", RegexOptions.CultureInvariant);
    private static string InspectionPhase = "entry";

    [GeneratedRegex(@"\A(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)\z", RegexOptions.CultureInvariant)]
    private static partial Regex VersionRegex();

    private static int Main(string[] args)
    {
        if (args.Length != 1 || args[0] != "--audit-installed-signed-main") return 70;
        try
        {
            InspectOriginalInstalledSignedMain();
            return 0;
        }
        catch (Exception ex)
        {
            // Bounded phase/type only. No paths, selector content or secrets.
            Console.Error.WriteLine($"Guardian audit refused: phase={InspectionPhase}; kind={ex.GetType().Name}; code=0x{ex.HResult:x8}");
            Debug.WriteLine("Equinox Local Guardian audit refused: " + ex.GetType().Name);
            return 70;
        }
    }

    private static JsonDocument ReadBoundedRecord(string file, int limit)
    {
        InspectionPhase = "signed-release-bounded-read";
        RequireNormalFile(file);
        // Verify the byte bound and parse using the SAME read-only Windows
        // handle. A separate FileInfo.Length + File.ReadAllBytes pathname read
        // could observe a replaced or expanded record after the size check.
        // Read sharing excludes competing write/delete opens while parsing.
        using var handle = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read);
        if (handle.Length is < 2 or > 65536 || handle.Length > limit)
            throw new InvalidDataException("Signed release record exceeds its strict size bound.");
        return JsonDocument.Parse(handle);
    }

    private static void RequireExactKeys(JsonElement element, string[] keys)
    {
        if (element.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("Managed release pointer is not an object.");
        var actual = element.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal).ToArray();
        if (!actual.SequenceEqual(keys.Order(StringComparer.Ordinal), StringComparer.Ordinal))
            throw new InvalidDataException("Managed release pointer contains unsupported keys.");
    }

    private static void RequireNormalDirectory(string path)
    {
        var info = new DirectoryInfo(path);
        if (!info.Exists || (info.Attributes & FileAttributes.ReparsePoint) != 0)
            throw new InvalidDataException("Managed directory is missing or a reparse point.");
    }

    private static void RequireNormalFile(string path)
    {
        var info = new FileInfo(path);
        if (!info.Exists || (info.Attributes & FileAttributes.ReparsePoint) != 0)
            throw new InvalidDataException("Managed executable or metadata is missing or a reparse point.");
    }

}
