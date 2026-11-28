// Static literals are also discovered by the app's Tailwind build.
const utilities = `
  flex inline-flex grid block inline-block flex-col flex-row flex-wrap
  items-start items-center items-end justify-start justify-between justify-center
  grid-cols-1 grid-cols-2 grid-cols-3 sm:grid-cols-2 md:grid-cols-3
  gap-1 gap-2 gap-3 gap-4 gap-6 p-1 p-2 p-3 p-4 p-6 px-2 px-3 px-4 py-1 py-2 py-3
  m-0 mt-1 mt-2 mt-4 mb-1 mb-2 mb-4 mx-auto w-full max-w-full min-w-0
  rounded rounded-md rounded-lg rounded-xl rounded-full border border-0
  border-neutral-200 border-neutral-700 border-indigo-200 shadow-sm shadow-md
  bg-white bg-neutral-50 bg-neutral-100 bg-neutral-900 bg-blue-50 bg-blue-600
  bg-indigo-50 bg-indigo-100 bg-emerald-50 bg-amber-50 bg-rose-50
  text-xs text-sm text-base text-lg text-xl text-2xl text-left text-center text-right
  text-white text-neutral-500 text-neutral-700 text-neutral-900 text-blue-700
  text-indigo-700 text-emerald-700 text-amber-700 text-rose-700
  font-medium font-semibold font-bold font-mono italic underline leading-relaxed
  truncate break-words whitespace-pre-wrap list-disc list-decimal
  hover:bg-neutral-100 hover:bg-blue-600 focus-visible:outline-2
`;
export const milkTailwindClasses = new Set(utilities.trim().split(/\s+/));

export function normalizeMilkState(state = {}) {
  if (state === null || typeof state !== 'object' || Array.isArray(state)) throw Error('Sway state must be an object');
  let budget = 4096;
  function valid(value, depth) {
    if (--budget < 0 || depth > 8) return false;
    if (Array.isArray(value)) return value.length <= 100 && value.every(item => valid(item,depth+1));
    if (value && typeof value === 'object') {
      const entries = Object.entries(value);
      return entries.length <= 32 && entries.every(([key,item]) =>
        /^[a-zA-Z][\w]{0,39}$/.test(key) && valid(item,depth+1));
    }
    if (typeof value === 'string') return value.length <= 1024;
    if (typeof value === 'number') return Number.isFinite(value);
    return typeof value === 'boolean' || value === null;
  }
  if (!valid(state,0)) throw Error('Sway state exceeds its size limit or contains an invalid value');
  return Object.fromEntries(Object.entries(state));
}
