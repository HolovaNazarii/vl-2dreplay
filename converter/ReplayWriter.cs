using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace VrfConvert;

// Output is a .js file ("vrfData({...});") so the viewer can load it with a <script> tag straight from disk.
internal static class ReplayWriter
{
    public const int Version = 7;   // raise when the format changes: older files get converted again

    public static void Write(ConvertedReplay r, string jsPath, string metaPath)
    {
        using (var fs = File.Create(jsPath))
        {
            fs.Write("vrfData("u8);
            using (var w = new Utf8JsonWriter(fs))
            {
                w.WriteStartObject();
                w.WriteNumber("v", Version);
                w.WriteString("id", r.Id);
                w.WriteString("map", r.MapPath);
                w.WriteString("branch", r.Branch);
                w.WriteString("recordedAt", r.RecordedAt.ToString("o"));
                w.WriteNumber("duration", MathF.Round(r.Duration, 2));

                w.WriteStartArray("players");
                foreach (var p in r.Players)
                {
                    w.WriteStartObject();
                    w.WriteNumber("id", p.Guid);
                    w.WriteString("subject", p.Subject);
                    if (p.Tier is { } tier) w.WriteNumber("tier", tier);
                    w.WriteString("dev", p.Dev);
                    w.WriteString("team", p.Team);
                    w.WriteEndObject();
                }
                w.WriteEndArray();

                w.WriteStartArray("rounds");
                foreach (var rd in r.Rounds)
                {
                    w.WriteStartObject();
                    w.WriteNumber("i", rd.Index);
                    w.WriteNumber("start", MathF.Round(rd.Start, 2));
                    if (rd.BuyEnd is { } b) w.WriteNumber("buyEnd", MathF.Round(b, 2));
                    if (rd.CombatEnd is { } c) w.WriteNumber("combatEnd", MathF.Round(c, 2));
                    if (rd.End is { } e) w.WriteNumber("end", MathF.Round(e, 2));
                    w.WriteString("winner", rd.Winner);
                    w.WriteString("winnerRole", rd.WinnerRole);
                    w.WriteString("result", rd.Result);
                    w.WriteString("attacker", rd.Attacker);
                    w.WriteEndObject();
                }
                w.WriteEndArray();

                // tracks: { "<playerId>": [t, x, y, yaw, t, x, y, yaw, ...] }
                w.WriteStartObject("tracks");
                foreach (var (ps, track) in r.Tracks)
                {
                    if (!r.Players.Any(p => p.Guid == ps)) continue;
                    w.WriteStartArray(ps.ToString());
                    foreach (var s in track)
                    {
                        w.WriteNumberValue(MathF.Round(s.T, 2));
                        w.WriteNumberValue((int)s.X);
                        w.WriteNumberValue((int)s.Y);
                        w.WriteNumberValue((int)s.Yaw);
                    }
                    w.WriteEndArray();
                }
                w.WriteEndObject();

                WriteNode(w, "kills", r.Kills);
                WriteNode(w, "spike", r.Spike);
                WriteNode(w, "carrier", r.Carrier);
                WriteNode(w, "shots", r.Shots);
                WriteNode(w, "damage", r.Damage);
                WriteNode(w, "abilities", r.Abilities);
                WriteNode(w, "revives", r.Revives);
                WriteNode(w, "pawns", r.Pawns);
                WriteNode(w, "casts", r.Casts);
                WriteNode(w, "state", r.State);
                WriteNode(w, "stats", r.Stats);
                WriteNode(w, "blinds", r.Blinds);
                WriteNode(w, "reveals", r.Reveals);
                WriteNode(w, "projectiles", r.Projectiles);
                w.WriteEndObject();
            }
            fs.Write(");\n"u8);
        }

        var score = r.Rounds.Where(x => x.Winner is not null).GroupBy(x => x.Winner!)
            .ToDictionary(g => g.Key, g => g.Count());
        var meta = new JsonObject
        {
            ["v"] = Version,
            ["id"] = r.Id,
            ["map"] = r.MapPath,
            ["recordedAt"] = r.RecordedAt.ToString("o"),
            ["duration"] = MathF.Round(r.Duration),
            ["rounds"] = r.Rounds.Count,
            ["score"] = JsonSerializer.SerializeToNode(score),
            ["players"] = new JsonArray(r.Players
                .Select(p => (JsonNode)new JsonObject { ["dev"] = p.Dev, ["team"] = p.Team }).ToArray()),
        };
        File.WriteAllText(metaPath, meta.ToJsonString(), Encoding.UTF8);
    }

    private static void WriteNode(Utf8JsonWriter w, string name, JsonNode node)
    {
        w.WritePropertyName(name);
        node.WriteTo(w);
    }
}
