using System.Text.Json.Nodes;

namespace VrfConvert;

internal readonly record struct Sample(float T, float X, float Y, float Yaw);

internal sealed class CharInfo
{
    public uint Guid;
    public string Dev = "";          // internal agent name, e.g. "Wushu" (Jett)
    public uint PlayerState;         // net guid of the owning BombPlayerState
    public float Spawned;
    public float? Closed;
    public readonly List<Sample> Track = new();
}

internal sealed class PlayerInfo
{
    public uint Guid;                // BombPlayerState net guid
    public string? Subject;          // Riot PUUID
    public int? Tier;                // competitive tier
    public string Dev = "";
    public string Team = "";
}

internal sealed class RoundInfo
{
    public int Index;
    public float Start;
    public float? BuyEnd;
    public float? CombatEnd;
    public float? End;
    public string? Winner;
    public string? WinnerRole;
    public string? Result;
    public string? Attacker;
}

internal sealed class AbilityObj
{
    public uint Guid;
    public string Dev = "";
    public string Name = "";
    public float T;
    public float? End;
    public float X, Y;
    public float? Yaw;               // direction it was cast in
    public uint OwnerChar;
    public string Slot = "";         // ability folder: 4, Q, E, X (not always the in-game key)
    public uint UsedAbility;         // ability actor last active for this agent+slot when the object appeared
    public JsonObject? Shape;        // real outline when the game sends one, see ViewerSink.Shapes.cs
}

// The equippable a player holds to use an ability; lives for the whole half.
internal sealed class AbilityActor
{
    public string Dev = "";
    public string Name = "";
    public string Slot = "";
    public uint OwnerChar;
    public int Charges;
    public readonly List<(float T, int Count)> ChargeLog = new();
}

internal sealed class BlindObj
{
    public float T, End;
    public string Kind = "";
    public uint Player, Char;
    public ulong? EffectId;
}

internal sealed class ProjectileObj
{
    public string Dev = "";
    public string Name = "";
    public string Slot = "";
    public uint OwnerChar;
    public float? End;
    public readonly List<Sample> Track = new();
}

internal sealed class ConvertedReplay
{
    public string Id = "";
    public string MapPath = "";
    public string Branch = "";
    public DateTime RecordedAt;
    public float Duration;
    public List<PlayerInfo> Players = new();
    public List<RoundInfo> Rounds = new();
    public Dictionary<uint, List<Sample>> Tracks = new();
    public JsonArray Kills = new();
    public JsonArray Spike = new();
    public JsonArray Carrier = new();
    public JsonArray Shots = new();
    public JsonArray Damage = new();
    public JsonArray Abilities = new();
    public JsonArray Revives = new();
    public JsonArray Pawns = new();
    public JsonArray Casts = new();
    public JsonArray Projectiles = new();
    public JsonObject State = new();
    public JsonObject Stats = new();
    public JsonArray Blinds = new();
    public JsonArray Reveals = new();
}
