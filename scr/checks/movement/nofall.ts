import { Player, GameMode, Vector3, system, world, EntityRidingComponent, EquipmentSlot } from "@minecraft/server";
import { currentConfig } from "../../data/config.js";
import { TPSCalculator, WorldUtils } from "../../util/util.js";
import { ACPlayer } from "../../data/type.js";
import { PermissionManager, DetectionType } from "../../permission.js";
import { addFlag } from "./flags.js";
import { executePunishment } from "../../util/punishment.js";
import { safeGetBlock, isLiquidId } from "./helpers.js";

// --- 落下判定 (computeServerIsFalling) ---
const DOWNWARD_VY_THRESHOLD = -0.08;
const CONSECUTIVE_DOWN_TICKS_THRESHOLD = 2;
const FALLING_VY_THRESHOLD = -0.15;

// --- スコア判定 (updateSpoofScore) ---
const ENDING_SPEED_Y = -3.5;
const TPS_LIMIT = 19.5;
const FALLING_VY_SPOOF_THRESHOLD = -0.2;
const SPEED_DELTA_THRESHOLD = 0.001;
const AIR_TICKS_SPOOF_THRESHOLD = 10;
const SPOOF_SCORE_MAX = 100;
const SPOOF_PUNISH_COOLDOWN_TICKS = 40;
const SPOOF_SCORE_RESET_FACTOR = 0.5;
const FORCE_SERVER_FALLING_GROUND_TICKS = 6000;

// --- メイン処理 (checkNofall) ---
const SPOOF_SCORE_DECAY_SPECIAL = 5;
const GENERAL_FALLING_VY_THRESHOLD = -0.1;
const NOFALL_CHECK_DELAY_TICKS = 20;
const SLOWFALL_BUFFER_SIZE = 5;
const SLOWFALL_VY_THRESHOLD = -0.1;
const SLOWFALL_BUFFER_KEEP = 4;

const lastSpoofPunishTick = new WeakMap<Player, number>();

function computeServerIsFalling(player: Player, data: ACPlayer): boolean {
    const n = data.Nofall;
    if (n.lastComputedTick === system.currentTick) return n.serverIsFalling;
    n.lastComputedTick = system.currentTick;

    const ridingComp = player.getComponent(EntityRidingComponent.componentId);
    const isRiding = ridingComp?.isValid ?? false;
    const isSpecial = isRiding || player.isClimbing || player.isFlying || player.isGliding || player.isInWater || player.isSwimming;

    const isOnGround = player.isOnGround;
    const speedY = data.moving.SpeedY;

    n.airTicks = isOnGround ? 0 : n.airTicks + 1;
    const isDownward = !isOnGround && speedY < DOWNWARD_VY_THRESHOLD && !isSpecial;
    n.consecutiveDownTicks = isDownward ? n.consecutiveDownTicks + 1 : 0;

    const definitelyFalling = n.consecutiveDownTicks >= CONSECUTIVE_DOWN_TICKS_THRESHOLD && speedY < FALLING_VY_THRESHOLD;
    n.fallingTicks = definitelyFalling ? n.fallingTicks + 1 : 0;

    n.serverIsFalling = definitelyFalling || (n.fallingTicks > 0 && !isOnGround);
    return n.serverIsFalling;
}

export function getEffectiveIsFalling(player: Player, data: ACPlayer): boolean {
    const n = data.Nofall;
    if (n.spoofScore >= currentConfig.Nofall.fallSpoofScoreThreshold ||
        n.forceServerFalling ||
        system.currentTick < n.forceServerFallingUntilTick) {
        return computeServerIsFalling(player, data);
    }
    return player.isFalling;
}

function updateSpoofScore(player: Player, data: ACPlayer, isOnGround: boolean): void {
    const cfg = currentConfig.Nofall;
    if (!cfg.fallSpoofEnabled) return;
    const n = data.Nofall;
    let delta = 0;
    const moving = data.moving;

    const isTerminalVelocity = moving.SpeedY <= ENDING_SPEED_Y;
    const isLongFall = n.isFallingFlag && (n.fallStartY - player.location.y) > 30;

    if (n.serverIsFalling) {
        if (isTerminalVelocity || isLongFall) {
            delta -= 3;
        } else {
            if (!player.isFalling) delta += 2;
            const speedDelta = Math.abs(moving.SpeedY - moving.LastSpeedY);
            const isLagging = TPSCalculator.getTPS() < TPS_LIMIT;
            if (!isLagging && speedDelta < SPEED_DELTA_THRESHOLD && moving.SpeedY < FALLING_VY_SPOOF_THRESHOLD) {
                delta += 1;
            }
        }
    } else if (!isOnGround) {
        if (!isTerminalVelocity && !isLongFall) delta -= 1;
    } else {
        delta -= 3;
    }

    if (n.airTicks > AIR_TICKS_SPOOF_THRESHOLD && !n.serverIsFalling && !isTerminalVelocity && !isLongFall) {
        delta += 1;
    }

    n.spoofScore = Math.max(0, Math.min(SPOOF_SCORE_MAX, n.spoofScore + delta));

    if (n.spoofScore >= cfg.fallSpoofScoreThreshold) {
        const lastTick = lastSpoofPunishTick.get(player) ?? -Infinity;
        if (system.currentTick - lastTick >= SPOOF_PUNISH_COOLDOWN_TICKS) {
            executePunishment({
                player,
                detection: "FallSpoof",
                punishment: cfg.fallSpoof.type,
                tempkickSeconds: cfg.fallSpoof.seconds,
                rollbackLocation: data.lastOnGround_loc,
                reason: `[ score: ${n.spoofScore}, vy: ${data.moving.SpeedY.toFixed(2)}, fallTicks: ${n.fallingTicks} ]`,
            });
            lastSpoofPunishTick.set(player, system.currentTick);
            n.forceServerFalling = true;
        }
        n.spoofScore = Math.floor(cfg.fallSpoofScoreThreshold * SPOOF_SCORE_RESET_FACTOR);
    }
}

function hasFeatherFalling(player: Player): boolean {
    try {
        const equippable = player.getComponent("equippable");
        if (!equippable) return false;

        const boots = equippable.getEquipmentSlot(EquipmentSlot.Feet).getItem();
        if (!boots) return false;

        const enchantments = boots.getComponent("enchantable")?.getEnchantments() ?? [];
        return enchantments.some(
            (e) => e.type.id === "minecraft:feather_falling" || e.type.id === "feather_falling"
        );
    } catch {
        return false;
    }
}

function checkOnGroundSpoof(player: Player, data: ACPlayer, loc: Vector3, isOnGround: boolean, isFalling: boolean, nowTick: number): void {
    const Nofall = currentConfig.Nofall;
    if (!Nofall.OnGroundSpoofEnabled) return;
    if (nowTick % Math.max(1, Nofall.onGroSpfScanTick) !== 0) return;
    if (!isOnGround || !isFalling) return;

    const feetBlock = safeGetBlock(player.dimension, Math.floor(loc.x), Math.floor(loc.y), Math.floor(loc.z));

    if (!feetBlock) return;

    if (feetBlock.isAir) {
        executePunishment({
            player,
            detection: "Nofall/OnGroundSpoof",
            punishment: Nofall.onGroSpf.type,
            tempkickSeconds: Nofall.onGroSpf.seconds,
            rollbackLocation: data.lastOnGround_loc,
        });
    }
}

function checkSlowFall(player: Player, data: ACPlayer, loc: Vector3, isSpecialMovement: boolean, isFalling: boolean, nowTick: number): void {
    const Nofall = currentConfig.Nofall;
    if (!Nofall.slowFallEnabled) return;

    const slowFall = data.Nofall.isslowFall;
    slowFall.unshift(loc.y - (data.lastLocation?.y ?? loc.y));

    if (slowFall.length >= SLOWFALL_BUFFER_SIZE) {
        const isConstantFall = data.moving.SpeedY < SLOWFALL_VY_THRESHOLD && data.moving.SpeedY !== 0;

        if (isConstantFall && !isSpecialMovement && isFalling && slowFall.every(v => v === slowFall[0])) {
            const vl = addFlag(data.slowfallFlag, nowTick);
            if (vl >= Nofall.slowFallFlagThreshold) {
                executePunishment({
                    player,
                    detection: "Nofall/SlowFall",
                    punishment: Nofall.slowFall.type,
                    tempkickSeconds: Nofall.slowFall.seconds,
                    rollbackLocation: data.lastOnGround_loc,
                    reason: `[ vy: ${data.moving.SpeedY.toFixed(3)} VL: ${vl} ]`,
                });
                data.slowfallFlag.vl = 0;
                data.slowfallFlag.lastFlagTick = 0;
            }
        }
        slowFall.length = SLOWFALL_BUFFER_KEEP;
    }
}

export function checkNofall(
    player: Player,
    data: ACPlayer,
    loc: Vector3,
    isSpecialMovement: boolean,
    nowTick: number,
    gm: GameMode,
    isOnGround: boolean,
    hasEffect: boolean,
): void {

    if (PermissionManager.shouldSkipDetection(player, DetectionType.Nofall)) {
        data.Nofall.spoofScore = 0;
        return;
    }
    const { Nofall } = currentConfig;
    if (!Nofall.NofallEnabled || !world.gameRules.fallDamage) {
        data.Nofall.spoofScore = 0;
        return;
    }

    const nofallData = data.Nofall;
    const dim = player.dimension;

    if (nofallData.forceServerFalling && isOnGround) {
        nofallData.forceServerFalling = false;
        nofallData.forceServerFallingUntilTick = system.currentTick + FORCE_SERVER_FALLING_GROUND_TICKS;
    }

    const feetId = safeGetBlock(dim, loc.x, loc.y - 0.1, loc.z)?.typeId;

    if (hasEffect || isSpecialMovement || player.isInWater || player.isSwimming || isLiquidId(feetId)) {
        nofallData.spoofScore = Math.max(0, nofallData.spoofScore - SPOOF_SCORE_DECAY_SPECIAL);
        nofallData.isFallingFlag = false;
        nofallData.isChecking = false;
        return;
    }

    computeServerIsFalling(player, data);
    updateSpoofScore(player, data, isOnGround);

    const isFalling = getEffectiveIsFalling(player, data);
    const isGeneralFalling = !isOnGround && data.moving.SpeedY < GENERAL_FALLING_VY_THRESHOLD;
    const serverFalling = computeServerIsFalling(player, data);

    const wasFallingBeforeLand = isOnGround && (nofallData.isFallingFlag || serverFalling);

    if (isOnGround && wasFallingBeforeLand && !nofallData.isChecking) {
        if (nofallData.tookFallDamage) {
            nofallData.isFallingFlag = false;
            nofallData.tookFallDamage = false;
        } else {
            const fallDistance = nofallData.fallStartY - loc.y;
            const threshold = TPSCalculator.scaleMultiplyFor(player, Nofall.distanceThreshold);
            const isFeatherFalling = hasFeatherFalling(player);

            if (fallDistance > threshold
                && !isFeatherFalling
                && !WorldUtils.isStandingOnSafeBlock(loc, dim.id)
                && !isLiquidId(feetId)) {

                nofallData.isChecking = true;
                data.nofallCheckStartY = nofallData.fallStartY;
                const expectedFallStartY = nofallData.fallStartY;

                system.runTimeout(() => {
                    if (!player.isValid) {
                        nofallData.isChecking = false;
                        nofallData.isFallingFlag = false;
                        nofallData.tookFallDamage = false;
                        data.nofallCheckStartY = undefined;
                        return;
                    }

                    const noNewFall = Math.abs(nofallData.fallStartY - (data.nofallCheckStartY ?? expectedFallStartY)) < 0.5;
                    const currentLoc = player.location;
                    const currentDim = player.dimension;
                    const currentFeetId = safeGetBlock(currentDim, currentLoc.x, currentLoc.y - 0.1, currentLoc.z)?.typeId;

                    const isNowSpecial = player.isFlying || player.isGliding || player.isInWater || player.isSwimming || player.isClimbing || player.getComponent("minecraft:riding")?.isValid;
                    const isNowSafe = (player.isOnGround && (WorldUtils.isStandingOnSafeBlock(currentLoc, currentDim.id) || isLiquidId(currentFeetId))) || isNowSpecial;

                    const stillHasFeatherFalling = hasFeatherFalling(player);

                    if (gm !== GameMode.Creative && gm !== GameMode.Spectator
                        && !nofallData.tookFallDamage
                        && !hasEffect
                        && !isSpecialMovement
                        && !isNowSafe
                        && !stillHasFeatherFalling
                        && noNewFall) {

                        executePunishment({
                            player,
                            detection: "Nofall/A-beta",
                            punishment: Nofall.aBeta.type,
                            tempkickSeconds: Nofall.aBeta.seconds,
                            rollbackLocation: data.lastOnGround_loc,
                            reason: `[ Distance: ${fallDistance.toFixed(2)} ]`,
                        });
                    }

                    nofallData.isChecking = false;
                    nofallData.isFallingFlag = false;
                    nofallData.tookFallDamage = false;
                    data.nofallCheckStartY = undefined;
                }, TPSCalculator.scaleTicksFor(player, NOFALL_CHECK_DELAY_TICKS));
            } else {
                nofallData.isFallingFlag = false;
            }
        }
    }

    if (!nofallData.isChecking) {
        if (isOnGround || data.moving.SpeedY > 0) {
            nofallData.isFallingFlag = false;
            if (isOnGround) {
                nofallData.fallStartY = loc.y;
            }
        } else if (isGeneralFalling && !nofallData.isFallingFlag) {
            nofallData.isFallingFlag = true;
            nofallData.fallStartY = loc.y;
        } else if (!serverFalling && !isOnGround) {
            nofallData.isFallingFlag = false;
        }
    }

    checkOnGroundSpoof(player, data, loc, isOnGround, isFalling, nowTick);
    checkSlowFall(player, data, loc, isSpecialMovement, isFalling, nowTick);
}

export function resetNofall(data: ACPlayer) {
    data.Nofall.isFallingFlag = false;
    data.Nofall.isslowFall.length = 0;
    data.Nofall.isChecking = false;
    data.Nofall.tookFallDamage = false;
    data.Nofall.spoofScore = 0;
    data.Nofall.lastComputedTick = -1;
    data.Nofall.forceServerFalling = false;
    data.Nofall.forceServerFallingUntilTick = 0;
}