import { Player, system } from "@minecraft/server";
import { ActionFormData, FormCancelationReason } from "@minecraft/server-ui";

const observeTasks = new Map<string, number>();

export class PlayerCameraUI {
    public static showObserveMenu(admin: Player, target: Player, back: () => void, retryCount = 0): void {
        if (!target.isValid) {
            admin.sendMessage("§cプレイヤーが見つかりません。");
            return back();
        }

        new ActionFormData()
            .title(`§l${target.name} を観察`)
            .body(`§7対象: §e${target.name}\n§7カメラ視点を選択してください。\n観察を終了する場合もう一度このフォームを開き終了してください。`)
            .button("§l一人称視点（対象の目線）")
            .button("§l三人称視点（後方追従）")
            .button("§c§l観察を終了")
            .button("§l戻る")
            .show(admin)
            .then((response) => {
                if (response.canceled) {
                    if (response.cancelationReason === FormCancelationReason.UserBusy && retryCount < 5) {
                        system.runTimeout(() => {
                            this.showObserveMenu(admin, target, back, retryCount + 1);
                        }, 10);
                        return;
                    }
                    return back();
                }

                const selection = response.selection;
                if (selection === undefined) return back();
                if (selection === 0) return this.startObserve(admin, target, "first");
                if (selection === 1) return this.startObserve(admin, target, "third");
                if (selection === 2) {
                    this.stopObserve(admin);
                    return this.showObserveMenu(admin, target, back);
                }
                back();
            });
    }

    private static startObserve(admin: Player, target: Player, mode: "first" | "third"): void {
        this.stopObserve(admin);
        if (!admin.isValid) return;

        const runId = system.runInterval(() => {
            if (!admin.isValid || !target.isValid) {
                this.stopObserve(admin);
                return;
            }

            try {
                if (mode === "first") {
                    const head = target.getHeadLocation();
                    const rot = target.getRotation();
                    const viewDir = target.getViewDirection();
                    const forwardOffset = 0.5;

                    const camLoc = {
                        x: head.x + viewDir.x * forwardOffset,
                        y: head.y + viewDir.y * forwardOffset,
                        z: head.z + viewDir.z * forwardOffset,
                    };

                    admin.camera.setCamera("minecraft:free", {
                        location: camLoc,
                        rotation: { x: rot.x, y: rot.y },
                    });
                } else {
                    const tLoc = target.location;
                    const yawRad = target.getRotation().y * Math.PI / 180;
                    const dist = 4;
                    const camLoc = {
                        x: tLoc.x + Math.sin(yawRad) * dist,
                        y: tLoc.y + 2,
                        z: tLoc.z - Math.cos(yawRad) * dist,
                    };
                    admin.camera.setCamera("minecraft:free", {
                        location: camLoc,
                        facingEntity: target,
                    });
                }
            } catch (e) {
                console.warn(`[PlayerCameraUI.startObserve] Camera update failed: ${e}`);
            }
        }, 1);

        observeTasks.set(admin.id, runId);
        admin.sendMessage(`§a${target.name} の観察を開始しました。`);
    }

    public static stopObserve(admin: Player): void {
        const runId = observeTasks.get(admin.id);
        if (runId !== undefined) {
            system.clearRun(runId);
            observeTasks.delete(admin.id);
        }
        if (admin.isValid) {
            system.run(() => {
                try {
                    admin.camera.clear();
                } catch (e) {
                    console.warn(`[PlayerCameraUI.stopObserve] Failed to clear camera: ${e}`);
                }
            });
        }
    }

    public static cleanupOnLeave(player: Player): void {
        this.stopObserve(player);
    }
}