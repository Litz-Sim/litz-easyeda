import partsDbData from './partsDb.json' with { type: 'json' };

export type PartKind = 'mcu' | 'analog' | 'passive' | 'io';

export interface DbPartEntry {
	type: string;
	kind: PartKind;
	attrs?: Record<string, string | number | boolean>;
}

export interface DbKeywordRule extends DbPartEntry {
	keywords: string[];
}

export interface DbPinRule {
	aliases?: Record<string, string | null>;
	containsAliases?: Array<{ match: string; pin: string }>;
	slashPrefixRegex?: string;
	pinNumbers?: Record<string, string>;
}

export interface PartsDbSchema {
	version: number;
	lcsc: Record<string, DbPartEntry>;
	rules: DbKeywordRule[];
	pinRules: Record<string, DbPinRule>;
}

const db: PartsDbSchema = {
	version: partsDbData.version,
	lcsc: { ...(partsDbData.lcsc as Record<string, DbPartEntry>) },
	rules: [...(partsDbData.rules as DbKeywordRule[])],
	pinRules: { ...(partsDbData.pinRules as Record<string, DbPinRule>) },
};

export function lookupLcscInDb(lcscPart: string | undefined): DbPartEntry | null {
	if (!lcscPart)
		return null;
	return db.lcsc[lcscPart.trim().toUpperCase()] ?? null;
}

export function matchKeywordRuleInDb(haystackUpper: string): DbPartEntry | null {
	for (const rule of db.rules) {
		if (rule.keywords.some(kw => haystackUpper.includes(kw))) {
			return {
				type: rule.type,
				kind: rule.kind,
				...(rule.attrs ? { attrs: { ...rule.attrs } } : {}),
			};
		}
	}
	return null;
}

export function findPinRuleInDb(type: string): DbPinRule | null {
	if (db.pinRules[type])
		return db.pinRules[type];
	for (const [key, rule] of Object.entries(db.pinRules)) {
		if (type.startsWith(key))
			return rule;
	}
	return null;
}

export function resolvePinWithRule(
	rule: DbPinRule,
	pinNumber: string,
	pinName: string,
): string | null | undefined {
	const nameUpper = pinName.trim().toUpperCase();
	const numTrim = pinNumber.trim();

	if (rule.aliases && nameUpper in rule.aliases) {
		return rule.aliases[nameUpper];
	}
	if (rule.containsAliases) {
		for (const item of rule.containsAliases) {
			if (nameUpper.includes(item.match))
				return item.pin;
		}
	}
	if (rule.slashPrefixRegex) {
		const head = nameUpper.split('/')[0] ?? '';
		if (new RegExp(rule.slashPrefixRegex).test(head))
			return head;
	}
	if (rule.pinNumbers && rule.pinNumbers[numTrim]) {
		return rule.pinNumbers[numTrim];
	}
	return undefined;
}

export function mergePartsDbPatch(patch: Partial<PartsDbSchema>): void {
	if (patch.lcsc)
		Object.assign(db.lcsc, patch.lcsc);
	if (patch.rules)
		db.rules.unshift(...patch.rules);
	if (patch.pinRules)
		Object.assign(db.pinRules, patch.pinRules);
}

export function getPartsDbStats(): { version: number; lcscCount: number; ruleCount: number; pinRuleCount: number } {
	return {
		version: db.version,
		lcscCount: Object.keys(db.lcsc).length,
		ruleCount: db.rules.length,
		pinRuleCount: Object.keys(db.pinRules).length,
	};
}
