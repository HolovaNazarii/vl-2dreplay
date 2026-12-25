using System.Text.Json.Nodes;
using Replay.Models.Events;

namespace VrfConvert;

// True outlines of abilities, as the game itself sends them. Times inside a shape are seconds since the object appeared.
//   len   = metres (Breach's Fault Line depends on the charge)
//   line  = [x1, y1, x2, y2] (Deadlock's barrier arms and ultimate, Vyse's wall)
//   path  = [dt, x, y, ...] points in the order they appear (Viper's wall, Fade's trails, the way back of Deadlock's ultimate)
//   move  = [dt, x, y, ...] where the object is (Iso's moving wall)
//   cells = [[dt, x, y, x, y, ...], ...] polygons on the ground (fire, acid, slow fields)
//   on    = [dt, 0|1, ...] Viper's wall raised or lowered
//   fire  = when it goes off (Fault Line, Sonic Sensor, Sova's ultimate)
//   fade  = the effect ends here, before the object is removed
internal sealed partial class ViewerSink
{
    private const float SlowCell = 160;   // distance between the nodes of Sage's slow field

    private readonly List<Laser> _lasers = new();
    private readonly Dictionary<uint, List<(float X, float Y)>> _movePaths = new();
    private readonly Dictionary<uint, HashSet<int>> _cellKeys = new();

    private sealed class Laser
    {
        public float T;
        public float? End;
        public uint Char;
        public long Effect;
    }

    private void OnShapeRpc(RpcReceived r)
    {
        if (_chars.TryGetValue(r.ActorNetGuid, out var ch))
        {
            if (ch.Dev == "Hunter") OnLaserRpc(r);
            return;
        }
        if (!_abilities.TryGetValue(r.ActorNetGuid, out var ab)) return;

        var dt = R(r.TimeSeconds - ab.T);
        switch (r.FunctionName)
        {
            case "MulticastPlayOneShotEffect" when ab.Name == "GameObject_Breach_E_SweetSpotFissure":
                var scale = Payload(r)?["FunctionVectorValues"]?.AsArray()
                    .FirstOrDefault(v => v?["Name"]?["TagName"]?.GetValue<string>() == "FXC.Scale")?["Value"];
                if (scale is not null) Shape(ab)["len"] = MathF.Round(Num(scale["x"]), 1);
                return;
            case "MulticastInitialize" when ab.Name.StartsWith("GameObject_CableJam"):
            case "Multicast Initialize Segment":
                SetLine(ab, Payload(r), "Start", "End");
                return;
            case "MulticastInitializeTrapAnchors":
                SetLine(ab, Payload(r), "WallStartPoint", "WallEndPoint");
                return;
            case "MulticastInitializeWall":
                SetLine(ab, Payload(r), "WallStartLocation", "WallEndLocation");
                return;
            case "MulticastAddSmokeScreenPoint":
                AddPoint(ab, dt, Payload(r)?["Translation"]);
                return;
            case "MulticastAddPoint":
                AddPoint(ab, dt, Payload(r)?["NewPoint"]);
                return;
            case "MulticastInitializeFromPoints":
            case "Multicast_InitializeSpline":
                var p = Payload(r);
                foreach (var point in (p?["InitialPoints"] ?? p?["Points"])?.AsArray() ?? []) AddPoint(ab, dt, point?["Position"]);
                return;
            case "FragmentInfo":
                AddCells(ab, dt, Payload(r)?["FragmentDelta"]);
                return;
            case "NetMulticastUpdateNodeGrid":
                AddNodes(ab, dt, Payload(r));
                return;
            case "DetonateZone":
                Shape(ab)["fire"] = dt;
                return;
            case "BeginFadeOut":
            case "MulticastBeginDissipate":
                if (Shape(ab)["fade"] is null) Shape(ab)["fade"] = dt;
                return;
        }
    }

    private void OnShapeExport(ExportGroupReceived g)
    {
        if (!g.IsActor && !_abilities.ContainsKey(g.ActorNetGuid)) return;
        if (!_abilities.TryGetValue(g.ActorNetGuid, out var ab)) return;
        var patch = ab.Name.StartsWith("Patch_");
        var screen = ab.Name.EndsWith("SmokeScreenManager");
        var cover = ab.Name.StartsWith("GameObject_Sequoia_4_MovingCover");
        if (!patch && !screen && !cover) return;

        var payload = Serialize(w => _json.WriteExportGroup(w, g))["payload"];
        if (payload is null) return;
        var dt = R(g.TimeSeconds - ab.T);
        if (patch) AddCells(ab, dt, payload["FragmentDelta"]);
        else if (screen && payload["WallActivated"] is { } on) Append(ab, "on", dt, on.GetValue<bool>() ? 1 : 0);
        else if (cover) OnCoverMove(ab, dt, payload);
    }

    private static JsonObject Shape(AbilityObj ab) => ab.Shape ??= new JsonObject();

    private static void Append(AbilityObj ab, string key, params JsonNode[] values)
    {
        if (Shape(ab)[key] is not JsonArray list) Shape(ab)[key] = list = new JsonArray();
        foreach (var v in values) list.Add(v);
    }

    private static void AddPoint(AbilityObj ab, float dt, JsonNode? p)
    {
        if (p is not null) Append(ab, "path", dt, (int)Num(p["x"]), (int)Num(p["y"]));
    }

    private static void SetLine(AbilityObj ab, JsonNode? p, string from, string to)
    {
        if (p?[from] is not { } a || p[to] is not { } b) return;
        Shape(ab)["line"] = new JsonArray((int)Num(a["x"]), (int)Num(a["y"]), (int)Num(b["x"]), (int)Num(b["y"]));
    }

    private void AddCells(AbilityObj ab, float dt, JsonNode? delta)
    {
        if (!_cellKeys.TryGetValue(ab.Guid, out var known)) _cellKeys[ab.Guid] = known = new HashSet<int>();
        foreach (var u in delta?["Updates"]?.AsArray() ?? [])
        {
            if (u?["ConvexHullPoints"] is not JsonArray hull || hull.Count < 3 || !known.Add((int)Num(u["ReplicationKey"]))) continue;
            var cell = new JsonArray(dt);
            foreach (var h in hull)
            {
                cell.Add((int)MathF.Round(Num(h?["Point"]?["x"])));
                cell.Add((int)MathF.Round(Num(h?["Point"]?["y"])));
            }
            Append(ab, "cells", cell);
        }
    }

    // Sage's slow field is a grid of nodes instead, turned the way the orb flew. Status 3 = frozen, 2 = behind a wall.
    private static void AddNodes(AbilityObj ab, float dt, JsonNode? grid)
    {
        if (grid?["Nodes"] is not JsonArray nodes || (int)Num(grid["LineSize"]) is var line && line < 1) return;
        var (sin, cos) = MathF.SinCos((ab.Yaw ?? 0) * MathF.PI / 180);
        for (var i = 0; i < nodes.Count; i++)
        {
            if ((int)Num(nodes[i]?["Status"]) != 3) continue;
            var cell = new JsonArray(dt);
            foreach (var (dx, dy) in new[] { (-0.5f, -0.5f), (0.5f, -0.5f), (0.5f, 0.5f), (-0.5f, 0.5f) })
            {
                var x = (Num(grid["MinX"]) + i % line + dx) * SlowCell;
                var y = (Num(grid["MinY"]) + i / line + dy) * SlowCell;
                cell.Add((int)MathF.Round(ab.X + x * cos - y * sin));
                cell.Add((int)MathF.Round(ab.Y + x * sin + y * cos));
            }
            Append(ab, "cells", cell);
        }
    }

    // The wall follows a polyline that arrives in pieces; the position counts its points (1.5 = halfway between the second and the third).
    private void OnCoverMove(AbilityObj ab, float dt, JsonNode payload)
    {
        if (!_movePaths.TryGetValue(ab.Guid, out var path)) _movePaths[ab.Guid] = path = new List<(float, float)>();
        var sent = payload["Trajectory"]?.AsArray();
        for (var i = 0; i < sent?.Count; i++)
        {
            if (sent[i]?["Position"] is not { } p) continue;
            while (path.Count <= i) path.Add((Num(p["x"]), Num(p["y"])));
            path[i] = (Num(p["x"]), Num(p["y"]));
        }
        if (path.Count < 2) return;

        var done = Math.Clamp(Num(payload["ServerPosition"]), 0, path.Count - 1);
        var k = Math.Min((int)done, path.Count - 2);
        var (a, b, f) = (path[k], path[k + 1], done - k);
        Append(ab, "move", dt, (int)(a.X + (b.X - a.X) * f), (int)(a.Y + (b.Y - a.Y) * f));
    }

    // Sova's ultimate spawns nothing: a shot is a one second charge effect on Sova, fired in the direction Sova looks when it ends.
    private void OnLaserRpc(RpcReceived r)
    {
        if (r.FunctionName == "MulticastPlayContinuousEffect")
        {
            var p = Payload(r);
            if (p?["EffectContainer"]?["path"]?.GetValue<string>() is not { } path || !path.Contains("FXC_Hunter_X_Ability_LaserChargeMulti")) return;
            _lasers.Add(new Laser { T = r.TimeSeconds, Char = r.ActorNetGuid, Effect = (long)Num(p["EffectId"]) });
        }
        else if (r.FunctionName == "MulticastStopContinuousEffect" && _lasers.Count > 0)
        {
            var last = _lasers.LastOrDefault(l => l.Char == r.ActorNetGuid && l.End is null);
            if (last is not null && (long)Num(Payload(r)?["EffectId"]) == last.Effect) last.End = r.TimeSeconds;
        }
    }

    // Written like the other objects: [charge start, end, dev, "Laser_Hunter_X", x, y, player, "X", yaw, { "fire": seconds of charge }]
    private void AddLasers(JsonArray abilities)
    {
        foreach (var l in _lasers)
        {
            var ps = PsOfChar(l.Char);
            var fire = l.End ?? l.T + 1;
            if (fire - l.T < 0.9f || ps == 0 || PosAt(ps, l.T) is null) continue;   // interrupted: Sova died or ran out of time
            var track = _tracks[ps];
            var next = track.FindIndex(s => s.T >= fire);
            var b = track[next < 0 ? track.Count - 1 : next];
            var a = next > 0 ? track[next - 1] : b;
            var f = b.T > a.T ? Math.Clamp((fire - a.T) / (b.T - a.T), 0, 1) : 0;
            var turn = ((b.Yaw - a.Yaw) % 360 + 540) % 360 - 180;
            abilities.Add(new JsonArray(R(l.T), R(fire + 0.8f), "Hunter", "Laser_Hunter_X",
                (int)(a.X + (b.X - a.X) * f), (int)(a.Y + (b.Y - a.Y) * f), ps, "X", MathF.Round(a.Yaw + turn * f, 1),
                new JsonObject { ["fire"] = R(fire - l.T) }));
        }
    }
}
