// Associations are anonymous and cannot restore a session or confer a plan.
const storageKey = 'vayad.accountSlots.v1';
interface Slots {salt:string; ids:string[]; active?:string|null}

function readSlots():Slots {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return {salt:crypto.randomUUID(),ids:[]};
  const slots = JSON.parse(raw) as Slots;
  if (typeof slots?.salt !== 'string' || !Array.isArray(slots.ids) || slots.ids.length > 3 ||
    !slots.ids.every(id=>typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)) ||
    (slots.active != null && !slots.ids.includes(slots.active))) throw new Error('Unavailable');
  return slots;
}

/** Called on confirmed local sign-out, before another sign-in can start. */
export function releaseActiveSlot() {
  try {
    const slots = readSlots();
    const ids = slots.ids.filter(id=>id !== slots.active);
    if (ids.length && slots.active !== undefined) {
      localStorage.setItem(storageKey,JSON.stringify({salt:slots.salt,ids,active:null}));
    } else localStorage.removeItem(storageKey);
  } catch { /* Unavailable storage must not prevent a secure sign-out. */ }
}

export function deviceSlot(owner:string, paid:boolean, cleanStart:()=>boolean, current:()=>boolean) {
  const update = async () => {
    const slots = readSlots();
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(slots.salt + owner));
    // The same WebView may have finished logging out while the digest or lock was pending.
    if (!current()) return false;
    const id = Array.from(new Uint8Array(digest), byte=>byte.toString(16).padStart(2,'0')).join('');
    // Older builds left anonymous slots after a full logout. Never displace a locked invoice.
    if ((slots.active === undefined || !paid) && cleanStart()) slots.ids = [];
    const limit = paid ? 3 : 1;
    const index = slots.ids.indexOf(id);
    if (index >= limit || (index === -1 && slots.ids.length >= limit)) return false;
    if (index === -1) slots.ids.push(id);
    slots.active = id;
    localStorage.setItem(storageKey,JSON.stringify(slots));
    return true;
  };
  return navigator.locks ? navigator.locks.request(storageKey,update) : update();
}
