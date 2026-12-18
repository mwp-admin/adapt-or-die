// Public API of the town/meta layer. Import from 'src/meta'.
export { loadMeta, formatMetaError, type MetaContent, type MetaError, type MetaLoadOptions } from './loader';
export { Town, HEART, perkBonuses, type FeverSwitches, splitLoot, rollRunLoot, spreadLoot, type BlueprintStatus, type BuyResult, type Bonuses, type Loadout, type RunReport, type RunReward, type Rng } from './town';
export { SaveStore, readSave, SAVE_KEY, type KeyValueStorage, type LoadStatus } from './save';
export type { BlueprintDef, BossMetaDef, BuildingDef, CostDef, IncursionDef, MetaConfigDef, ResourceDef, SaveDataT, PerkDef, SiteDef, UnlockKind, WeaponDef, BonusStat } from './schema';
export { UNLOCK_KINDS, BONUS_STATS } from './schema';
export { getTown, getMeta, resetSave, skillName, skillInfo, prettifyId } from './session';
export { rollSites, siteLevel, resourcePool, MAX_SITES } from './sites';
