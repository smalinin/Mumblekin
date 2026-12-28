// SPDX-License-Identifier: MPL-2.0
export const personalDefaults = {
  memoryEnabled: true,
  memorySuggest: false,
  memoryAgent: true,
  memoryShared: false,
  memorySize: 1500,
  memoryTotal: 8000,
  memoryShow: true,
  mentionsEnabled: true,
  mentionCount: 4,
  mentionSize: 12000,
  mentionConfirm: "always",
  mentionUrl: true,
  skillsEnabled: true,
  skillAuto: false,
  skillCount: 3,
  skillSize: 12000,
  skillSticky: false,
  skillShow: true,
};
export const personalLimits = {
  memorySize: [100, 12000],
  memoryTotal: [100, 64000],
  mentionCount: [1, 12],
  mentionSize: [100, 100000],
  skillCount: [1, 10],
  skillSize: [100, 48000],
};
export function personalSettings(raw, form = false) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("Invalid personal settings");
  const result = {};
  for (const [key, fallback] of Object.entries(personalDefaults)) {
    let value = Object.hasOwn(raw, key) ? raw[key] : fallback;
    if (form)
      value =
        typeof fallback === "number"
          ? Number(value)
          : typeof fallback === "boolean"
            ? value === "true"
            : value;
    const bounds = personalLimits[key];
    if (
      typeof value !== typeof fallback ||
      (bounds && (!Number.isInteger(value) || value < bounds[0] || value > bounds[1])) ||
      (key === "mentionConfirm" && !["always", "chat"].includes(value))
    )
      throw Error("Invalid setting · " + key);
    result[key] = value;
  }
  return result;
}
