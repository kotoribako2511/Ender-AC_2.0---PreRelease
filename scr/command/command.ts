import {
    world, system, Player, CommandPermissionLevel,
    CustomCommandOrigin, CustomCommandStatus, ItemStack, CustomCommandParamType,
    StartupEvent, CustomCommandRegistry, CustomCommand, CustomCommandResult
} from "@minecraft/server";
import { BanManager, MuteManager, currentConfig, SessionIdMap, ConfigManager } from "../data/config.js";
import { ICommand, CommandInvoker, getPlayerData } from "../util/util.js";
import { AdminActionLogManager } from "../log.js";
import { PermissionManager, PermissionLevel } from "../permission.js";
import {
    ACState, hasServerOwner, isServerOwnerByName, isServerOwnerById,
    isServerOwnerByPlayer, saveServerOwner, reloadServerOwnerCache,
    isDebugMode, setDebugMode, t,
} from "../state.js";
import { kickPlayer } from "@minecraft/server-admin";
import { CommandDefinition, CommandParam, getPlayerContext, failure, success } from "./registry.js";
import { DP_KEYS } from "../util/constants.js";
import { safeCall } from "../util/safe.js";

let settingOpener: ((player: Player) => void) | null = null;
let instructionOpener: ((player: Player, language?: string) => void) | null = null;

export function registerSettingOpener(fn: (player: Player) => void): void { settingOpener = fn; }
export function registerInstructionOpener(fn: (player: Player, language?: string) => void): void { instructionOpener = fn; }

export class KickCommand implements ICommand {
    constructor(private playerName: string, private reason: string = "") { }
    execute(): void {
        const target = world.getPlayers({ name: this.playerName })[0];
        let ok = false;
        if (target?.isValid) {
            safeCall(() => {
                ok = target.runCommand(`kick @s "${this.reason}"`).successCount > 0;
            }, () => { ok = false; });
        }
        if (!ok) {
            safeCall(() => {
                ok = world.getDimension("overworld").runCommand(`kick "${this.playerName}" "${this.reason}"`).successCount > 0;
            }, () => { ok = false; });
        }
        if (!ok && target) {
            safeCall(() => {
                kickPlayer(target, this.reason);
                ok = true;
            }, () => { ok = false; });
        }
        if (!ok && target) {
            safeCall(() => target.triggerEvent("ender:kick"));
            world.sendMessage(`${currentConfig.System.prefix} §c${this.playerName} を強制退出させました`);
        }
        if (ok) world.sendMessage(`${currentConfig.System.prefix} §c${this.playerName} をKickしました`);
    }
}

export class BanCommand implements ICommand {
    constructor(private target: Player, private reason: string = "", private durationMs: number | null = null, private by: string = "System") { }
    execute(): void {
        const persistentId = SessionIdMap.get(this.target.name) ?? this.target.id;
        CommandInvoker.execute(new KickCommand(this.target.name, this.reason));
        BanManager.addBanList(this.target.name, persistentId, this.reason, this.durationMs, this.by);
        AdminActionLogManager.addLog({
            time: Date.now(), admin: this.by,
            action: this.durationMs === null ? "ban" : "tempban",
            target: this.target.name, targetId: persistentId,
            reason: this.reason, duration: this.durationMs,
        });
    }
}

export function kick(playerName: string, reason: string = ""): void { CommandInvoker.execute(new KickCommand(playerName, reason)); }
export const ban = (target: Player, reason: string = "", durationMs: number | null = null, by: string = "System"): void => {
    CommandInvoker.execute(new BanCommand(target, reason, durationMs, by));
};

export function banOffline(name: string, persistentId: string, reason: string, durationMs: number | null, by: string): void {
    for (const p of world.getPlayers()) if (p.name === name) CommandInvoker.execute(new KickCommand(name, reason));
    BanManager.addBanList(name, persistentId, reason, durationMs, by);
    AdminActionLogManager.addLog({
        time: Date.now(), admin: by,
        action: durationMs === null ? "ban" : "tempban",
        target: name, targetId: persistentId, reason, duration: durationMs,
    });
}

export function unbanOffline(name: string, by: string): boolean {
    const entry = BanManager.findByName(name);
    if (!entry) return false;
    BanManager.removeBanList(entry.persistentId, entry.name);
    AdminActionLogManager.addLog({ time: Date.now(), admin: by, action: "unban", target: name });
    return true;
}

export function muteOffline(name: string, persistentId: string, reason: string, durationMs: number | null, by: string): boolean {
    if (!MuteManager.mute(name, persistentId, reason, durationMs, by)) return false;
    AdminActionLogManager.addLog({
        time: Date.now(), admin: by,
        action: durationMs === null ? "mute" : "tempmute",
        target: name, targetId: persistentId, reason, duration: durationMs,
    });
    return true;
}

export function unmuteOffline(name: string, by: string): boolean {
    if (!MuteManager.unmute(name)) return false;
    AdminActionLogManager.addLog({ time: Date.now(), admin: by, action: "unmute", target: name });
    return true;
}

export function parseDuration(str: string): number | null | undefined {
    if (!str) return undefined;
    const lower = str.toLowerCase().trim();
    if (lower === "perm" || lower === "permanent" || lower === "0" || lower === "永久") return null;
    const match = lower.match(/^(\d+)\s*([smhd])$/i);
    if (!match) return undefined;
    const value = parseInt(match[1], 10);
    if (isNaN(value) || value <= 0) return undefined;
    const unitMs = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
    const unit = match[2].toLowerCase() as keyof typeof unitMs;
    return value * (unitMs[unit] ?? 0) || undefined;
}

export function formatDuration(ms: number | null): string {
    if (ms === null) return "永久";
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return `${sec}秒`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}分`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}時間`;
    return `${Math.floor(hr / 24)}日`;
}

export function formatRemaining(expireAt: number | null): string {
    if (expireAt === null) return "§c永久";
    const remain = expireAt - Date.now();
    if (remain <= 0) return "§a期限切れ";
    return `§e${formatDuration(remain)}`;
}

function setTeleportGrace(player: Player, ticks: number): void {
    safeCall(() => {
        const data = getPlayerData(player);
        data.teleport.allowedUntilTick = Math.max(data.teleport.allowedUntilTick, system.currentTick + ticks);
    });
}

function normalizeLanguageCode(input: string | undefined): "ja" | "en" | undefined {
    if (!input) return undefined;
    const v = input.toLowerCase().trim();
    if (["ja", "jp", "japanese", "日本語", "jp_jp"].includes(v)) return "ja";
    if (["en", "english", "en_us", "en_gb", "英語"].includes(v)) return "en";
    return undefined;
}

const STRING = CustomCommandParamType.String;
const LOCATION = CustomCommandParamType.Location
const  FLOAT = CustomCommandParamType.Float
const PLAYER_SELECTOR = CustomCommandParamType.PlayerSelector;

const commands: CommandDefinition[] = [
    {
        name: "eac:start",
        description: "Enable Ender-AC and grant owner permission to the executor",
        permissionLevel: CommandPermissionLevel.Any,
        handler: (ctx) => {
            const src = ctx.player;
            if (!src) return failure("Player only");
            const name = src.name;
            const id = src.id;
            const existing = hasServerOwner();
            const isOwner = isServerOwnerByName(name) || isServerOwnerById(id);
            if (existing && !isOwner) return failure("Only the server owner can run this command.");
            if (!existing) saveServerOwner(name, id);

            const wasEnabled = ACState.enabled;
            ACState.enabled = true;
            system.run(() => {
                safeCall(() => {
                    const target = world.getPlayers({ name })[0];
                    if (!target?.isValid) {
                        world.sendMessage(`${currentConfig.System.prefix} §c${t("AC有効化に失敗しました (Owner付与)", "Failed to enable AC (Owner permissions granted)")}`);
                        return;
                    }
                    PermissionManager.setPermission(target, PermissionLevel.Owner);
                    world.sendMessage(`${currentConfig.System.prefix} §a${wasEnabled ? t("Owner権限を再付与しました", "I have re-granted you Owner permissions.") : t("ACを有効化し、Owner権限を付与しました", "I have enabled AC and granted you Owner permissions.")} (${name})`);
                    target.runCommand(`clear @s ender:admin_tool`)
                    target.getComponent("minecraft:inventory")?.container.addItem(new ItemStack("ender:admin_tool", 1));
                }, (e) => {
                    console.warn(`${currentConfig.System.prefix} §ceac:start: ${e}`);
                }, "eac:start.system.run");
            });
            return success();
        },
    },
    {
        name: "eac:op",
        description: "Grant Admin permission to a player",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [{ name: "target", type: PLAYER_SELECTOR }],
        permission: (ctx) => PermissionManager.getPermissionLevel(ctx.player) >= PermissionLevel.Owner
            ? true : { error: "Only Server Owner or Owner can use this." },
        handler: (ctx, [targets]) => {
            const target = (targets as Player[])[0];
            if (!target) return failure("Target not found");
            if (target.id === ctx.player?.id) return failure("You cannot grant permission to yourself.");
            PermissionManager.setPermission(target, PermissionLevel.Admin);
            world.sendMessage(`${currentConfig.System.prefix} §a${target.name} に Admin 権限を付与しました。`);
            return success();
        },
    },
    {
        name: "eac:owner",
        description: "Grant Owner permission to a player",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [{ name: "target", type: PLAYER_SELECTOR }],
        permission: (ctx) => PermissionManager.getPermissionLevel(ctx.player) >= PermissionLevel.Owner
            ? true : { error: "Only Server Owner or Owner can use this." },
        handler: (ctx, [targets]) => {
            const target = (targets as Player[])[0];
            if (!target) return failure("Target not found");
            if (target.id === ctx.player?.id) return failure("You cannot grant permission to yourself.");
            PermissionManager.setPermission(target, PermissionLevel.Owner);
            world.sendMessage(`${currentConfig.System.prefix} §a${target.name} に Owner 権限を付与しました。`);
            return success();
        },
    },
    {
        name: "eac:deop",
        description: "Remove permission from a player",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [{ name: "target", type: PLAYER_SELECTOR }],
        permission: (ctx) => PermissionManager.getPermissionLevel(ctx.player) >= PermissionLevel.Owner
            ? true : { error: "Only Server Owner or Owner can use this." },
        handler: (ctx, [targets]) => {
            const target = (targets as Player[])[0];
            if (!target) return failure("Target not found");
            if (target.id === ctx.player?.id) return failure("You cannot remove your own permission.");
            if (isServerOwnerByPlayer(target)) return failure("Cannot remove Server Owner.");
            PermissionManager.setPermission(target, PermissionLevel.Player);
            world.sendMessage(`${currentConfig.System.prefix} §a${target.name} の権限を剥奪しました。`);
            return success();
        },
    },
    {
        name: "eac:tp",
        description: "Teleport target to coordinates (bypasses AC detection)",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [
            { name: "victim", type: PLAYER_SELECTOR },           // 誰を
            { name: "destination", type: LOCATION },                  // どこへ (x y z / ~ / ^)
            { name: "rotationY", type: FLOAT, optional: true },     // yaw
            { name: "rotationX", type: FLOAT, optional: true },     // pitch
        ],
        handler: (ctx, [victims, location, rotY, rotX]) => {
            const list = (victims as Player[] | undefined) ?? [];
            const loc = location as { x: number; y: number; z: number } | undefined;
            if (!list.length || !loc) return failure("Invalid arguments");

            const rotation = (rotY !== undefined && rotX !== undefined)
                ? { x: Number(rotX), y: Number(rotY) } : undefined;

            system.run(() => {
                safeCall(() => {
                    for (const target of list) {
                        if (!target?.isValid) continue;
                        setTeleportGrace(target, 20);
                        target.teleport(
                            { x: loc.x, y: loc.y, z: loc.z },
                            rotation
                                ? { dimension: target.dimension, rotation }
                                : { dimension: target.dimension },
                        );
                    }
                }, (e) => ctx.player?.sendMessage(`§cTeleport failed: ${e}`), "eac:tp");
            });
            return success();
        },
    },
    {
        name: "eac:tp-to",
        description: "Teleport target to another player (bypasses AC detection)",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [
            { name: "victim", type: PLAYER_SELECTOR },        
            { name: "destination", type: PLAYER_SELECTOR },          
        ],
        handler: (ctx, [victims, destinations]) => {
            const list = (victims as Player[] | undefined) ?? [];
            const destList = (destinations as Player[] | undefined) ?? [];
            const dest = destList[0];
            if (!list.length || !dest?.isValid) return failure("Invalid arguments");

            system.run(() => {
                safeCall(() => {
                    for (const target of list) {
                        if (!target?.isValid) continue;
                        setTeleportGrace(target, 20);
                        target.teleport(dest.location, { dimension: dest.dimension });
                    }
                }, (e) => ctx.player?.sendMessage(`§cTeleport failed: ${e}`), "eac:tp-to");
            });
            return success();
        },
    },
    {
        name: "eac:debug",
        description: "Toggle AC debug mode (disables all bypasses)",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        permission: (ctx) => (PermissionManager.isOwner(ctx.player) || isServerOwnerByPlayer(ctx.player))
            ? true : { error: "You do not have permission." },
        handler: () => {
            const next = !isDebugMode();
            setDebugMode(next);
            world.sendMessage(`${currentConfig.System.prefix} §eDebug mode: ${next ? "§a§lENABLED" : "§c§lDISABLED"}`);
            return success();
        },
    },
    {
        name: "eac:ban",
        description: "Ban a player temporarily or permanently",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [
            { name: "target", type: STRING },
            { name: "duration", type: STRING },
            { name: "reason", type: STRING, optional: true },
        ],
        handler: (ctx, [target, duration, reason]) => {
            const durationMs = parseDuration(String(duration));
            if (durationMs === undefined) return failure("Invalid duration. Use e.g. 10m, 1h, 1d, perm.");
            const name = String(target);
            const persistentId = SessionIdMap.get(name) ?? name;
            if (BanManager.isBanned(persistentId, name)) return failure(`${name} is already banned.`);
            banOffline(name, persistentId, String(reason ?? ""), durationMs, ctx.adminName);
            world.sendMessage(`${currentConfig.System.prefix} §c${name} was banned by ${ctx.adminName} (${formatDuration(durationMs)})`);
            return success();
        },
    },
    {
        name: "eac:unban",
        description: "Unban a player",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [{ name: "target", type: STRING }],
        handler: (ctx, [target]) => {
            if (!unbanOffline(String(target), ctx.adminName)) return failure(`${target} is not banned.`);
            world.sendMessage(`${currentConfig.System.prefix} §a${target} was unbanned by ${ctx.adminName}`);
            return success();
        },
    },
    {
        name: "eac:mute",
        description: "Mute a player temporarily or permanently",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [
            { name: "target", type: STRING },
            { name: "duration", type: STRING },
            { name: "reason", type: STRING, optional: true },
        ],
        handler: (ctx, [target, duration, reason]) => {
            const durationMs = parseDuration(String(duration));
            if (durationMs === undefined) return failure("Invalid duration. Use e.g. 10m, 1h, 1d, perm.");
            const name = String(target);
            const persistentId = SessionIdMap.get(name) ?? name;
            if (!muteOffline(name, persistentId, String(reason ?? ""), durationMs, ctx.adminName)) return failure(`${name} is already muted.`);
            world.sendMessage(`${currentConfig.System.prefix} §c${name} was muted by ${ctx.adminName} (${formatDuration(durationMs)})`);
            return success();
        },
    },
    {
        name: "eac:unmute",
        description: "Unmute a player",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [{ name: "target", type: STRING }],
        handler: (ctx, [target]) => {
            if (!unmuteOffline(String(target), ctx.adminName)) return failure(`${target} is not muted.`);
            world.sendMessage(`${currentConfig.System.prefix} §a${target} was unmuted by ${ctx.adminName}`);
            return success();
        },
    },
    {
        name: "eac:setting",
        description: "Open Ender-AC settings panel",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        permission: (ctx) => (PermissionManager.isOwner(ctx.player) || isServerOwnerByPlayer(ctx.player))
            ? true : { error: "You do not have permission to open this panel." },
        handler: (ctx) => {
            system.run(() => {
                if (ctx.player && settingOpener) settingOpener(ctx.player);
                else ctx.player?.sendMessage(`${currentConfig.System.prefix} §cSetting opener not registered.`);
            });
            return success();
        },
    },
    {
        name: "eac:instruction",
        description: "Show Ender-AC instructions (optional: ja / en)",
        permissionLevel: CommandPermissionLevel.Any,
        params: [{ name: "language", type: STRING, optional: true }],
        handler: (ctx, [language]) => {
            let lang: "ja" | "en" | undefined;
            if (language !== undefined && String(language).trim().length > 0) {
                lang = normalizeLanguageCode(String(language));
                if (!lang) return failure("Invalid language. Use 'ja' or 'en'.");
            }
            system.run(() => {
                if (ctx.player && instructionOpener) instructionOpener(ctx.player, lang);
                else ctx.player?.sendMessage(`${currentConfig.System.prefix} §cInstruction opener not registered.`);
            });
            return success();
        },
    },
    {
        name: "eac:lang",
        description: "Set Ender-AC display language (ja / en)",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        params: [{ name: "language", type: STRING }],
        permission: (ctx) => (PermissionManager.isOwner(ctx.player) || isServerOwnerByPlayer(ctx.player))
            ? true : { error: "You do not have permission." },
        handler: (ctx, [language]) => {
            const lang = normalizeLanguageCode(String(language));
            if (!lang) return failure("Invalid language. Use 'ja' or 'en'.");
            system.run(() => {
                world.setDynamicProperty(DP_KEYS.language, lang);
                world.sendMessage(`${currentConfig.System.prefix} §aLanguage set to §e${lang === "ja" ? "日本語" : "English"}§a.`);
            });
            return success();
        },
    },
    {
        name: "eac:reload",
        description: "Reload Ender-AC config and data",
        permissionLevel: CommandPermissionLevel.GameDirectors,
        handler: () => {
            try {
                ConfigManager.loadConfig();
                BanManager.loadBanConfig();
                MuteManager.loadMuteConfig();
                AdminActionLogManager.loadLogs();
                reloadServerOwnerCache();
                world.sendMessage(`${currentConfig.System.prefix} §aConfig and data reloaded.`);
                if (!ACState.enabled) {
                    world.sendMessage(t(
                        "§e[Ender-AC] §fACは現在停止しています。§a/eac:start §fを実行して起動してください。",
                        "§e[Ender-AC] §fAC is currently stopped. Run §a/eac:start §fto enable it.",
                    ));
                }
                return success();
            } catch (e) {
                return failure(`Reload failed: ${e}`);
            }
        },
    },
];

export function handleCommandRegistry(initEvent: StartupEvent): void {
    const registry = initEvent?.customCommandRegistry;
    if (!registry) {
        console.warn(`${currentConfig.System.prefix} §eCustomCommandRegistry not available. /eac commands disabled.`);
        return;
    }

    for (const def of commands) {
        safeCall(() => {
            const mandatory: { name: string; type: CustomCommandParamType }[] = [];
            const optional: { name: string; type: CustomCommandParamType }[] = [];
            if (def.params) {
                let optionalStarted = false;
                for (const p of def.params) {
                    const entry = { name: p.name, type: p.type };
                    if (p.optional) { optional.push(entry); optionalStarted = true; }
                    else {
                        if (optionalStarted) throw new Error(`Mandatory param after optional in ${def.name}`);
                        mandatory.push(entry);
                    }
                }
            }
            const callback = (origin: CustomCommandOrigin, ...args: unknown[]): CustomCommandResult | undefined => {
                const ctx = getPlayerContext(origin);
                if (def.permission) {
                    const result = def.permission(ctx);
                    if (result !== true) return { status: CustomCommandStatus.Failure, message: result.error };
                }
                return def.handler(ctx, args) as CustomCommandResult | undefined;
            };

            const customCommand: CustomCommand = {
                name: def.name,
                description: def.description,
                permissionLevel: def.permissionLevel,
                mandatoryParameters: mandatory,
                optionalParameters: optional,
            };

            registry.registerCommand(customCommand, callback);
        }, (e) => {
            console.warn(`${currentConfig.System.prefix} §c[${def.name}] register failed: ${e}`);
        });
    }
}