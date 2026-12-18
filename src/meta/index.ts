// Public API of the town/meta layer. Import from 'src/meta'.
export { loadMeta, formatMetaError, type MetaContent, type MetaError, type MetaLoadOptions } from './loader';
export { Town, HEART, type FeverSwitches, splitLoot, rollRunLoot, spreadLoot, type BlueprintStatus, type BuyResult, type Bonuses, type Loadout, type RunReport, type RunReward, type Rng } from './town';
export { SaveStore, readSave, SAVE_KEY, type KeyValueStorage, type LoadStatus } from './save';
export type { ArmorDef, BlueprintDef, BossMetaDef, BuildingDef, CostDef, IncursionDef, MetaConfigDef, ResourceDef, SaveDataT, SiteDef, UnlockKind, UpgradeDef, WeaponDef, BonusStat } from './schema';
export { UNLOCK_KINDS, BONUS_STATS } from './schema';
export { getTown, getMeta, resetSave, skillName, skillInfo, prettifyId } from './session';
export { rollSites, siteLevel, resourcePool, MAX_SITES } from './sites';
