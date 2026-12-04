using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace VrfConvert;

// VrfViewer                                            - the program itself (see App)
// VrfViewer <replay.vrf | folder> [output folder] [--force]   - only convert
// Writes <id>.js (replay data for the viewer) and refreshes index.js in the output folder.
internal static class Program
{
    public static string DemosFolder => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VALORANT", "Saved", "Demos");

    private static int Main(string[] args)
    {
        if (args.Length == 0) return App.Run();

        App.AttachConsole(-1);
        var positional = args.Where(a => !a.StartsWith("--")).ToList();
        var force = args.Contains("--force");
        if (positional.Count < 1)
        {
            Console.WriteLine("Usage: VrfViewer <replay.vrf | folder> [output folder] [--force]");
            return 1;
        }
        var outDir = Path.GetFullPath(positional.Count > 1 ? positional[1] : "data");
        Directory.CreateDirectory(outDir);
        return Convert(Pending(positional[0], outDir, force), outDir, true, force);
    }

    // Replays that are new, changed, or were converted by an older version; newest first.
    public static List<string> Pending(string input, string outDir, bool force)
    {
        string[] files = File.Exists(input) ? [input] : Directory.Exists(input) ? Directory.GetFiles(input, "*.vrf") : [];
        return files.OrderByDescending(File.GetLastWriteTimeUtc).Where(f => force || !IsConverted(f, outDir)).ToList();
    }

    // The .meta.json is written last, so without it the conversion was interrupted.
    private static bool IsConverted(string file, string outDir)
    {
        var js = Path.Combine(outDir, Path.GetFileNameWithoutExtension(file) + ".js");
        if (!File.Exists(js) || !File.Exists(Path.ChangeExtension(js, ".meta.json"))) return false;
        if (File.GetLastWriteTimeUtc(js) < File.GetLastWriteTimeUtc(file)) return false;
        using var reader = new StreamReader(js);
        var start = new char[32];
        return new string(start, 0, reader.ReadBlock(start)).StartsWith($"vrfData({{\"v\":{ReplayWriter.Version},");
    }

    public static int Convert(List<string> files, string outDir, bool lookUpNames, bool force)
    {
        var failures = 0;
        for (var i = 0; i < files.Count; i++)
        {
            var id = Path.GetFileNameWithoutExtension(files[i]);
            var sw = Stopwatch.StartNew();
            try
            {
                var replay = ReplayConverter.Convert(files[i]);
                ReplayWriter.Write(replay, Path.Combine(outDir, id + ".js"), Path.Combine(outDir, id + ".meta.json"));
                Console.WriteLine($"ok    {id}  {replay.MapPath}  {replay.Rounds.Count} rounds  {sw.Elapsed.TotalSeconds:F0}s");
            }
            catch (Exception ex)
            {
                failures++;
                Console.WriteLine($"FAIL  {id}: {ex.GetType().Name}: {ex.Message}");
            }
            if (i < files.Count - 1) IndexWriter.Write(outDir, files.Count - 1 - i);
        }

        if (lookUpNames) Nicknames.Update(outDir, force).GetAwaiter().GetResult();
        IndexWriter.Write(outDir, 0);
        return failures == 0 ? 0 : 2;
    }
}

internal static class IndexWriter
{
    // `left` = replays still to come; the open page keeps reading the list until it is zero.
    public static void Write(string outDir, int left)
    {
        var items = new JsonArray();
        foreach (var meta in Directory.GetFiles(outDir, "*.meta.json"))
        {
            try { items.Add(JsonNode.Parse(File.ReadAllText(meta))); } catch { /* ignore broken meta */ }
        }
        var sorted = new JsonArray(items
            .OrderByDescending(n => n?["recordedAt"]?.GetValue<string>())
            .Select(n => n?.DeepClone())
            .ToArray());
        File.WriteAllText(Path.Combine(outDir, "index.js"), $"vrfIndex({sorted.ToJsonString()}, {left});\n", Encoding.UTF8);
    }
}
