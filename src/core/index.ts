// Public API of the core runtime. Import from 'src/core', not from its files.
export { ActionController, type Action, type EndReason, type StartOptions } from './actions';
export { Character, Component, OverrideStack, Scope, type CharacterEvents, type Ctor } from './character';
export { ContentStore, formatError, loadContent, type Content, type ContentError, type LoadOptions } from './content/loader';
export type { AdaptationDef, CharacterDef, ConfigDef, EffectDef, RoomDef, SkillDef, SlotDef, SlotName, StateDef, Tuning } from './content/schema';
export { Emitter } from './events';
export { num, type NumValue, type Vars } from './expr';
export { Registry, registerEffect, registerTag, registry, type EffectContext, type EffectType, type TagBehaviour, type TagContext } from './registry';
export { SkillAction, effectTags, type SpawnEffect } from './skill';
export { TagSet, matchTags, type TagQuery } from './tags';
export { ContentSkillSource, DEFAULT_COMBO_GRACE, DEFAULT_HOLD_TIME, SlotController, type InputSource, type SkillSource, type SlotControllerOptions } from './slots';
