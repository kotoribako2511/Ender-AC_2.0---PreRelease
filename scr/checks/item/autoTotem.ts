import { Player, EquipmentSlot, system, EntityEquippableComponent, EffectAddAfterEvent, world } from "@minecraft/server";
import { currentConfig } from "../../data/config.js";
import { Console, getPlayerData, TPSCalculator, staffMessage, MathUtils } from "../../util/util.js";
import { AutoTotemEfName, AutoTotemEfDra, AutoTotemEfDra2 } from "../../data/lists/info.js";
import { ACPlayer } from "../../data/type.js";
import { PermissionManager, DetectionType } from "../../permission.js";
import { MC_PLAYER } from "../../util/constants.js";

const activePolls = new Map<string, number>();

export function AutoTotem(ev: EffectAddAfterEvent, now: number): void {
    if (!ev.entity.isValid || ev.entity.typeId !== MC_PLAYER) return;
    if (PermissionManager.shouldSkipDetection(ev.entity as Player, DetectionType.AutoTotem)) return;

    const data = getPlayerData(ev.entity as Player);
    const arr = data.AutoTotem.AutoTotemArr;
    arr.unshift({ effectName: ev.effect.typeId as string, dration: ev.effect.duration, date: now });

    if (arr.length >= 3) {
        const [a, b, c] = arr;
        const nameArr = [a.effectName, b.effectName, c.effectName];
        const drationArr = [a.dration, b.dration, c.dration];
        const sameEffect = MathUtils.isEqual(nameArr, AutoTotemEfName);
        const sameDuration = MathUtils.isEqual(drationArr, AutoTotemEfDra);
        const sameDuration2 = MathUtils.isEqual(drationArr, AutoTotemEfDra2);
        const sameTick = a.date === c.date;
        const Hp = ev.entity.getComponent("minecraft:health")?.currentValue

        if(!Hp) return;
        const thresholdHp = 4
        const checklowHp = Hp < thresholdHp;
        const hasTotem = data.AutoTotem.lastMainhand || data.AutoTotem.lastOffhand;

        if (sameEffect && (sameDuration || sameDuration2) && sameTick && checklowHp && hasTotem) {
            data.AutoTotem.Activation = true;
            data.AutoTotem.Tick = system.currentTick;
            startAutoTotemPolling(ev.entity as Player);
        }
    }

    if (arr.length > 2) arr.length = 2;
}

function startAutoTotemPolling(player: Player): void {
    const cfg = currentConfig.AutoTotem;
    if (!cfg.enabled) return;

    const existing = activePolls.get(player.id);
    if (existing !== undefined) {
        system.clearRun(existing);
        activePolls.delete(player.id);
    }

    const maxTicks = TPSCalculator.scaleTicks(cfg.threshold) + 3;
    let checks = 0;

    const runId = system.runInterval(() => {
        checks++;

        if (!player.isValid || checks > maxTicks) {
            system.clearRun(runId);
            if (activePolls.get(player.id) === runId) {
                activePolls.delete(player.id);
            }
            return;
        }

        const data = getPlayerData(player);
        if (!data.AutoTotem.Activation) {
            system.clearRun(runId);
            if (activePolls.get(player.id) === runId) {
                activePolls.delete(player.id);
            }
            return;
        }

        if (PermissionManager.shouldSkipDetection(player, DetectionType.AutoTotem)) {
            system.clearRun(runId);
            if (activePolls.get(player.id) === runId) {
                activePolls.delete(player.id);
            }
            return;
        }

        const equippable = player.getComponent("equippable");
        processAutoTotemTick(player, data, system.currentTick, equippable);
    });

    activePolls.set(player.id, runId);
}

export function processAutoTotemTick(player: Player, data: ACPlayer, now: number, equippable: EntityEquippableComponent | undefined): void {
    const cfg = currentConfig.AutoTotem;
    if (!cfg.enabled) return;
    if (PermissionManager.shouldSkipDetection(player, DetectionType.AutoTotem)) return;

    const AutoTotem = data.AutoTotem;
    const offhand = equippable?.getEquipmentSlot(EquipmentSlot.Offhand).getItem()?.typeId === "minecraft:totem_of_undying";
    const Mainhand = equippable?.getEquipmentSlot(EquipmentSlot.Mainhand).getItem()?.typeId === "minecraft:totem_of_undying";

    if (AutoTotem.lastMainhand || AutoTotem.lastOffhand) {
        const flag =
            (AutoTotem.lastOffhand && offhand && !(AutoTotem.lastMainhand && Mainhand)) ||
            (AutoTotem.lastMainhand && offhand && !(Mainhand && AutoTotem.lastOffhand)) ||
            (AutoTotem.lastMainhand && AutoTotem.lastOffhand && Mainhand && offhand);

        if (AutoTotem.Activation && (now - AutoTotem.Tick) <= TPSCalculator.scaleTicks(cfg.threshold) && flag) {
            Console(player, "The interval to equip a totem is too short.");
            staffMessage(player, "The interval to equip a totem is too short.");
        }
    }

    if (!offhand) return;
    AutoTotem.Activation = false;
    AutoTotem.lastMainhand = Mainhand;
    AutoTotem.lastOffhand = offhand;
    AutoTotem.AutoTotemArr = [];
    AutoTotem.Tick = 0;
}