using System.Buffers;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using CliReader.JsonExport;
using Replay.Models.Events;
using Replay.Valorant.Events.Combat;
using Replay.Valorant.Events.Flashes;
using Replay.Valorant.Events.Movement;
using Replay.Valorant.Events.Nearsights;

namespace VrfConvert;

// Collects only what the 2D viewer needs while the parser streams events.
internal sealed partial class ViewerSink : IReplayEventSink, IRemoteCharacterMovementSink
{
    private const float SampleInterval = 0.1f;   // 10 Hz position samples
    private const float TeleportDistance = 400f; // always keep a sample after a jump this large

    [GeneratedRegex(@"^Default__(\w+?)_PC_C$")] private static partial Regex PcArchetype();
    [GeneratedRegex(@"^/Game/Characters/(\w+)/S0/")] private static partial Regex AbilityClass();
    [GeneratedRegex(@"^(GameObject|Zone|Patch|Pawn|Path)_", RegexOptions.IgnoreCase)] private static partial Regex AbilityObject();

    [GeneratedRegex(@"^/Game/Equippables/Guns/(\w+/\w+)/|/Ability_\w+/(?:\w+/)?Gun_")] private static partial Regex GunFolder();

    private readonly ReplayEventJsonWriter _json = new(new ReplayJsonNormalizer());
    private readonly Dictionary<uint, CharInfo> _chars = new();
    private readonly Dictionary<uint, PlayerInfo> _players = new();
    private readonly Dictionary<uint, AbilityObj> _abilities = new();
    private readonly Dictionary<uint, string> _equipNames = new();
    private readonly Dictionary<int, JsonNode> _roundResults = new();
    private readonly List<RoundInfo> _rounds = new();
    private readonly List<(float T, uint Killer, uint Victim)> _killNotices = new();
    private readonly List<JsonNode> _damage = new();
    private readonly List<JsonNode> _spikeRaw = new();
    private readonly List<(float T, string Kind, uint Char)> _carrierRaw = new();
    private readonly List<JsonNode> _shotsRaw = new();
    private readonly List<(float T, uint Revived, uint Reviver)> _revives = new();
    private float _lastTime;

    public void Emit(ReplayEvent e)
    {
        if (e.TimeSeconds > _lastTime) _lastTime = e.TimeSeconds;
        switch (e)
        {
            case ActorSpawned s: OnSpawn(s); break;
            case ActorClosed c: OnClosed(c); break;
            case ExportGroupReceived g: OnExport(g); break;
            case RpcReceived r: OnRpc(r); break;
            case ValorantShotReceived shot: OnShot(shot); break;
            case ValorantFlashPlayerHit hit: OnFlashHit(hit); break;
            case ValorantNearsightPlayerHit hit: OnNearsightHit(hit); break;
            case ValorantNearsightPlayerEffectEnded ended: OnNearsightEnded(ended); break;
            case RemoteCharacterMovementReceived m: EmitRemoteCharacterMovement(m); break;
        }
    }

    public void EmitRemoteCharacterMovement(RemoteCharacterMovementReceived m)
    {
        var move = m.Move;
        if (move.ErrorSentinel) return;
        var p = move.Position;
        if (p.X == 0 && p.Y == 0 && p.Z == 0) return;

        var ch = Char(m.ShooterCharacterNetGuidValue);
        var t = m.TimeSeconds;
        if (ch.Track.Count > 0)
        {
            var last = ch.Track[^1];
            if (t < last.T) return;
            var dx = (float)p.X - last.X;
            var dy = (float)p.Y - last.Y;
            if (t - last.T < SampleInterval && dx * dx + dy * dy < TeleportDistance * TeleportDistance) return;
        }
        ch.Track.Add(new Sample(t, (float)p.X, (float)p.Y, (float)move.Yaw));
    }

    private CharInfo Char(uint guid)
    {
        if (!_chars.TryGetValue(guid, out var ch))
        {
            ch = new CharInfo { Guid = guid };
            _chars[guid] = ch;
        }
        return ch;
    }

    private PlayerInfo Player(uint guid)
    {
        if (!_players.TryGetValue(guid, out var p))
        {
            p = new PlayerInfo { Guid = guid };
            _players[guid] = p;
        }
        return p;
    }

    private RoundInfo? CurrentRound => _rounds.Count > 0 ? _rounds[^1] : null;

    private JsonNode Serialize(Action<Utf8JsonWriter> write)
    {
        var buffer = new ArrayBufferWriter<byte>(1024);
        using (var writer = new Utf8JsonWriter(buffer)) write(writer);
        return JsonNode.Parse(buffer.WrittenSpan)!;
    }

    private static uint Ref(JsonNode? node) => node?["net_guid"]?.GetValue<uint>() ?? 0;
    private static float Num(JsonNode? node) => node is JsonValue v ? (v.TryGetValue<double>(out var d) ? (float)d : v.TryGetValue<float>(out var f) ? f : v.TryGetValue<int>(out var i) ? i : 0) : 0;
}
