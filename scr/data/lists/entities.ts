export const ENTITY_RESET_ENTITIES: readonly string[] = [
    "minecraft:minecart",
    "minecraft:chest_minecart",
    "minecraft:command_block_minecart",
    "minecraft:furnace_minecart",
    "minecraft:hopper_minecart",
    "minecraft:tnt_minecart",
    "minecraft:spawner_minecart",
    "minecraft:oak_boat",
    "minecraft:spruce_boat",
    "minecraft:birch_boat",
    "minecraft:jungle_boat",
    "minecraft:acacia_boat",
    "minecraft:dark_oak_boat",
    "minecraft:mangrove_boat",
    "minecraft:cherry_boat",
    "minecraft:bamboo_raft",
    "minecraft:pale_oak_boat",
    "minecraft:oak_chest_boat",
    "minecraft:spruce_chest_boat",
    "minecraft:birch_chest_boat",
    "minecraft:jungle_chest_boat",
    "minecraft:acacia_chest_boat",
    "minecraft:dark_oak_chest_boat",
    "minecraft:mangrove_chest_boat",
    "minecraft:cherry_chest_boat",
    "minecraft:bamboo_chest_raft",
    "minecraft:pale_oak_chest_boat",
];

export const ENTITY_ILLEGAL_ENTITIES: readonly string[] = [
    "minecraft:tnt",
    "minecraft:tnt_minecart",
    "minecraft:command_block_minecart",
    "minecraft:wither",
    "minecraft:agent",
];

export const ENTITY_NOTICE_ENTITIES: readonly string[] = [
    "minecraft:npc",
    "minecraft:hopper_minecart",
    "minecraft:chest_minecart",
    "minecraft:ender_dragon",
];

export const SPAWNEGG_ILLEGAL_EGGS: readonly string[] = [
    "minecraft:agent_spawn_egg",
    "minecraft:elder_guardian_spawn_egg",
    "minecraft:ender_dragon_spawn_egg",
    "minecraft:magma_cube_spawn_egg",
    "minecraft:npc_spawn_egg",
    "minecraft:slime_spawn_egg",
    "minecraft:warden_spawn_egg",
    "minecraft:wither_spawn_egg",
    "minecraft:ghast_spawn_egg",
];

export const DANGEROUS_ENTITIES = new Set<string>([
    "minecraft:tnt",
    "minecraft:tnt_minecart",
    "minecraft:chest_minecart",
    "minecraft:hopper_minecart",
    "minecraft:command_block_minecart",
    "minecraft:wither",
    "minecraft:ghast",
    "minecraft:ender_dragon",
    "minecraft:ender_crystal",
    "minecraft:npc",
    "minecraft:agent",
    "minecraft:tripod_camera",
    "minecraft:fireworks_rocket"
]);