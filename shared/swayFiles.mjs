export const swaySourceExtensions = [".sway", ".milk"];
export const swayStyleExtensions = [".swaystyle", ".milkstyle", ...swaySourceExtensions];

export function isSwaySource(filename) {
  return typeof filename === "string" && swaySourceExtensions.some(extension => filename.toLowerCase().endsWith(extension));
}
