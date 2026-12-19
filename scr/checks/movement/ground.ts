import { Player, system, Vector3, world } from "@minecraft/server";
import { currentConfig } from "../../data/config.js";
import { TPSCalculator } from "../../util/util.js";
import { ACPlayer } from "../../data/type.js";
import { PermissionManager, DetectionType } from "../../permission.js";
import { safeGetBlock, isFullSolidBlock, isInBubbleColumn, isSlowBlockId } from "./helpers.js";
import { executePunishment } from "../../util/punishment.js";
import { getCachedBlock } from "../../util/blockCache.js";
import { addFlag, decayFlag } from "./flags.js";
import { MC_AIR } from "../../util/constants.js";

//step
const Speedthreshold = 1.5;

//NoSlow
const Grace = 20;
const NoSlowDecayTicks = 40;
const NoSlowDecayAmount = 1;
const NoslowVlthreshold = 3;

//AirSwim
const AirSwimDecayTicks = 40;
const AirSwimDecayAmount = 1

export function checkFastFall(player: Player, loc: Vector3, isOnGround: boolean, speedY: number): void {
    if (PermissionManager.shouldSkipDetection(player, DetectionType.FastFall)) return;
    const cfg = currentConfig.FastFall;
    if (!cfg?.enabled) return;
    if (isOnGround) return;
    if (player.isGliding || player.isInWater || player.isSwimming || !player.isFalling) return;
    if (isInBubbleColumn(player, loc)) return;

    if (speedY < cfg.threshold) {
        executePunishment({
            player,
            detection: "FastFall",
            punishment: cfg.punish.type,
            freezeTicks: cfg.freezeTicks,
            tempkickSeconds: cfg.punish.seconds,
            reason: `vy: ${speedY.toFixed(3)}`,
        });
    }
}

export function checkNoSlow(player: Player, data: ACPlayer, loc: Vector3, movingSpeed: number, nowTick: number): void {
    if (PermissionManager.shouldSkipDetection(player, DetectionType.NoSlow)) return;
    const cfg = currentConfig.NoSlow;
    if (!cfg?.enabled) return;

    const flag = data.noSlowFlag;
    decayFlag(flag, nowTick, NoSlowDecayTicks, NoSlowDecayAmount);

    const swingGraceTicks = TPSCalculator.scaleTicks(Grace);
    if (data.Noswing.swing_tick !== undefined && data.Noswing.swing_tick > 0 && nowTick - data.Noswing.swing_tick < swingGraceTicks) return;

    const feetBlock = safeGetBlock(player.dimension, loc.x, loc.y, loc.z);
    if (!feetBlock?.isValid || !isSlowBlockId(feetBlock.typeId)) return;
    if (movingSpeed <= cfg.threshold) return;

    const vl = addFlag(flag, nowTick);
    if (vl < NoslowVlthreshold) return;

    executePunishment({
        player,
        detection: "NoSlow",
        punishment: cfg.punish.type,
        freezeTicks: cfg.freezeTicks,
        tempkickSeconds: cfg.punish.seconds,
        reason: `block: ${feetBlock.typeId}, speed: ${movingSpeed.toFixed(3)} VL: ${vl}`,
    });
    flag.vl = 0;
    flag.lastFlagTick = 0;
}

export function checkAirSwim(player: Player, data: ACPlayer, isOnGround: boolean, nowTick: number): void {
    if (PermissionManager.shouldSkipDetection(player, DetectionType.AirSwim)) return;
    const cfg = currentConfig.AirSwim;
    if (!cfg?.enabled) return;

    const flag = data.airSwimFlag;
    decayFlag(flag, nowTick, AirSwimDecayTicks, AirSwimDecayAmount);
    if (player.isInWater) return;
    if (isOnGround) return;
    if (!player.isSwimming) return;
    if (player.isFlying || player.isGliding || player.isClimbing) return;
    if (isInBubbleColumn(player, player.location)) return;

    const loc = player.location;
    const feetBlock = safeGetBlock(player.dimension, loc.x, loc.y - 0.5, loc.z);
    if (!feetBlock || feetBlock.typeId !== MC_AIR) return;

    const vl = addFlag(flag, nowTick);
    if (vl < 3) return;

    executePunishment({
        player,
        detection: "AirSwim",
        punishment: cfg.punish.type,
        freezeTicks: cfg.freezeTicks,
        tempkickSeconds: cfg.punish.seconds,
    });
    flag.vl = 0;
    flag.lastFlagTick = 0;
}

export function checkStep(player: Player, data: ACPlayer, loc: Vector3, isSpecialMovement: boolean, movingSpeed: number, speedY: number, isOnGround: boolean): void {
    if (PermissionManager.shouldSkipDetection(player, DetectionType.Step)) return;
    const { Step } = currentConfig;
    if (!Step.enabled || !data.Lock.Ride || isSpecialMovement) return;
    if (!isOnGround) return;

    if (speedY > Speedthreshold && Number.isInteger(speedY) && movingSpeed > TPSCalculator.scaleMultiply(Step.minSpeed)) {
        const under = safeGetBlock(player.dimension, loc.x, loc.y - 0.5, loc.z);
        if (!under) return;
        if (isFullSolidBlock(under)) {
            executePunishment({
                player,
                detection: "step/A",
                punishment: Step.punish.type,
                tempkickSeconds: Step.punish.seconds,
                rollbackLocation: data.lastLocation,
                reason: `block: "${under.typeId}", speed: ${movingSpeed.toFixed(2)}`,
            });
        }
    }
}