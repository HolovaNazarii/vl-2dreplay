using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace VrfConvert;

// Replays only hold account ids (PUUID). The Riot Client running on this PC can turn them into nicknames
// through its local API on 127.0.0.1, so no login token is ever read here. Results are kept in names.js.
internal static partial class Nicknames
{
    private const int BatchSize = 50;

    [GeneratedRegex("\"subject\":\"([0-9a-f-]{36})\"")]
    private static partial Regex SubjectPattern();

    public static async Task Update(string outDir, bool refreshAll)
    {
        var file = Path.Combine(outDir, "names.js");
        var names = Load(file);
        var missing = Subjects(outDir).Where(id => refreshAll || !names.ContainsKey(id)).ToList();
        if (missing.Count == 0) return;

        try
        {
            using var client = Connect();
            if (client is null)
            {
                Console.WriteLine($"names {missing.Count} unknown nicknames: start the Riot Client and run again");
                return;
            }

            var found = 0;
            foreach (var batch in missing.Chunk(BatchSize))
            {
                using var response = await client.PostAsJsonAsync("player-account/lookup/v1/namesets-for-puuids", new { puuids = batch });
                if (!response.IsSuccessStatusCode)
                {
                    Console.WriteLine($"names Riot Client answered {(int)response.StatusCode}: sign in to it and run again");
                    break;
                }
                var body = await response.Content.ReadFromJsonAsync<JsonObject>();
                foreach (var set in body?["namesets"]?.AsArray() ?? [])
                {
                    var name = (string?)set?["gnt"]?["gameName"];
                    if (string.IsNullOrEmpty(name) || (string?)set!["puuid"] is not { } id) continue;
                    names[id] = $"{name}#{(string?)set["gnt"]!["tagLine"]}";
                    found++;
                }
            }
            if (found > 0) File.WriteAllText(file, "vrfNames(" + JsonSerializer.Serialize(names) + ");\n", Encoding.UTF8);
            Console.WriteLine($"names {found} of {missing.Count} nicknames found");
        }
        catch (Exception ex) when (ex is HttpRequestException or IOException or TaskCanceledException or JsonException or InvalidOperationException)
        {
            Console.WriteLine($"names lookup failed: {ex.Message}");
        }
    }

    private static SortedDictionary<string, string> Load(string file)
    {
        if (!File.Exists(file)) return [];
        var text = File.ReadAllText(file);
        try { return JsonSerializer.Deserialize<SortedDictionary<string, string>>(text[(text.IndexOf('(') + 1)..text.LastIndexOf(')')]) ?? []; }
        catch (Exception ex) when (ex is JsonException or ArgumentOutOfRangeException) { return []; }
    }

    // The player list is at the very start of every replay file.
    private static HashSet<string> Subjects(string outDir)
    {
        var ids = new HashSet<string>();
        var buffer = new char[8192];
        foreach (var meta in Directory.GetFiles(outDir, "*.meta.json"))
        {
            var data = meta.Replace(".meta.json", ".js");
            if (!File.Exists(data)) continue;
            using var reader = new StreamReader(data);
            var length = reader.ReadBlock(buffer, 0, buffer.Length);
            foreach (Match m in SubjectPattern().Matches(new string(buffer, 0, length))) ids.Add(m.Groups[1].Value);
        }
        return ids;
    }

    // The lockfile holds the port and one-time password of the local API: name:pid:port:password:protocol.
    private static HttpClient? Connect()
    {
        var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Riot Games", "Riot Client", "Config", "lockfile");
        if (!File.Exists(path)) return null;
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        using var reader = new StreamReader(stream);
        var parts = reader.ReadToEnd().Split(':');
        if (parts.Length < 5) return null;

        // Self-signed certificate; the request never leaves this PC.
        var handler = new HttpClientHandler { UseProxy = false, ServerCertificateCustomValidationCallback = (_, _, _, _) => true };
        var client = new HttpClient(handler) { BaseAddress = new Uri($"https://127.0.0.1:{parts[2]}/"), Timeout = TimeSpan.FromSeconds(15) };
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes("riot:" + parts[3])));
        return client;
    }
}
