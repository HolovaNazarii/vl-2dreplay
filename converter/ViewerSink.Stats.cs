using System.Text.Json.Nodes;
using Replay.Models.Descriptors;
using Replay.Models.Events;
using Replay.Unreal.Parsing;
using Replay.Valorant.GameState;

namespace VrfConvert;

// The combat score the game shows on its scoreboard; the parser has no descriptor for it.
public sealed class PlayerScoreDescriptor : ExportGroupDescriptor<PlayerScoreDescriptor>
{
    public override string Path => "/Script/ShooterGame.PlayerScoreComponent";
    public override ExportCategory Categories => ExportCategory.GameState;
    public override ExportGroupKind Kind => ExportGroupKind.Component;

    public int Score { get; set; }

    protected override void Configure() => AddProperty(x => x.Score, ExportCategory.GameState).Int32();
}

// Scoreboard numbers, taken from the combat reports the game keeps for every player and round.
internal sealed partial class ViewerSink
{
    private const float TradeSeconds = 3f;
    private const int HeadRegion = 1;

    private sealed class Duel
    {
        public float Damage, Received;
        public bool Killed, Assisted;
        public readonly Dictionary<(int, int), (int Region, int Hits)> Hits = new();
    }

    private sealed class LifeReport
    {
        public bool Died;
        public readonly Dictionary<int, Duel> Duels = new();
    }

    private readonly Dictionary<uint, uint> _infoOwner = new();   // PlayerInfo actor (owns the reports) -> player state
    private readonly Dictionary<uint, int> _score = new();
    private readonly Dictionary<(uint Info, int Round), SortedDictionary<int, LifeReport>> _reports = new();

    private void OnStatsExport(ExportGroupReceived g)
    {
        if (g.Payload is PlayerScoreDescriptor score) _score[g.ActorNetGuid] = Math.Max(score.Score, _score.GetValueOrDefault(g.ActorNetGuid));   // only grows; some updates carry no score
        if (g.Payload is not BombCombatReportComponentDescriptor { Rounds: { } rounds }) return;

        // Updates are sparse: whatever is missing keeps its earlier value.
        foreach (var round in rounds.Updates)
        {
            if (round.Reports is null) continue;
            if (!_reports.TryGetValue((g.ActorNetGuid, round.Index), out var lives))
                _reports[(g.ActorNetGuid, round.Index)] = lives = new SortedDictionary<int, LifeReport>();
            foreach (var report in round.Reports.Updates)
            {
                if (!lives.TryGetValue(report.Index, out var life)) lives[report.Index] = life = new LifeReport();
                if (report.Died is { } died) life.Died = died;
                foreach (var u in report.Interactions?.Updates ?? [])
                {
                    if (!life.Duels.TryGetValue(u.Index, out var duel)) life.Duels[u.Index] = duel = new Duel();
                    if (u.DamageDealt is { } damage) duel.Damage = damage;
                    if (u.DamageReceived is { } received) duel.Received = received;
                    if (u.DidKill is { } kill) duel.Killed = kill;
                    if (u.AssistType is { } assist) duel.Assisted = assist != 0;
                    foreach (var dealt in u.DealtInteractions?.Updates ?? [])
                    foreach (var hit in dealt.Regions?.Updates ?? [])
                    {
                        var old = duel.Hits.GetValueOrDefault((dealt.Index, hit.Index));
                        duel.Hits[(dealt.Index, hit.Index)] = (hit.Region ?? old.Region, hit.Hits ?? old.Hits);
                    }
                }
            }
        }
    }

    private JsonObject BuildStats(JsonArray kills)
    {
        var result = new JsonObject();
        var team = _players.Values.ToDictionary(p => p.Guid, p => p.Team);
        var fights = kills.Select(k => (T: Num(k!["t"]), Round: k["r"]!.GetValue<int>(), Killer: k["k"]!.GetValue<uint>(), Victim: k["v"]!.GetValue<uint>()))
            .Where(k => team.GetValueOrDefault(k.Killer) is { } a && team.GetValueOrDefault(k.Victim) is { } b && a != b)
            .ToList();
        var first = fights.GroupBy(k => k.Round).Select(r => r.First()).ToList();

        foreach (var (info, ps) in _infoOwner)
        {
            var played = _reports.Where(r => r.Key.Info == info).ToList();
            if (played.Count == 0) continue;
            int k = 0, d = 0, a = 0, kast = 0, multi = 0;
            float damage = 0, taken = 0;
            var regions = new SortedDictionary<int, int>();
            foreach (var ((_, round), lives) in played)
            {
                var duels = lives.Values.SelectMany(l => l.Duels.Values).ToList();
                int rk = duels.Count(x => x.Killed), ra = duels.Count(x => x.Assisted), rd = lives.Values.Count(l => l.Died);
                k += rk; a += ra; d += rd;
                damage += duels.Sum(x => x.Damage);
                taken += duels.Sum(x => x.Received);
                foreach (var (region, hits) in duels.SelectMany(x => x.Hits.Values))
                    regions[region] = regions.GetValueOrDefault(region) + hits;
                if (rk >= 3) multi++;
                var traded = fights.Any(f => f.Round == round && f.Victim == ps &&
                    fights.Any(r => r.Round == round && r.Victim == f.Killer && r.T >= f.T && r.T - f.T <= TradeSeconds));
                if (rk > 0 || ra > 0 || rd == 0 || traded) kast++;
            }
            result[ps.ToString()] = new JsonObject
            {
                ["score"] = _score.GetValueOrDefault(ps), ["k"] = k, ["d"] = d, ["a"] = a, ["dmg"] = (int)MathF.Round(damage), ["taken"] = (int)MathF.Round(taken),
                ["head"] = regions.GetValueOrDefault(HeadRegion), ["hits"] = regions.Values.Sum(),
                ["kast"] = kast, ["mk"] = multi,
                ["fk"] = first.Count(f => f.Killer == ps), ["fd"] = first.Count(f => f.Victim == ps),
            };
        }
        return result;
    }
}
