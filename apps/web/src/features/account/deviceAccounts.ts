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

async function slotId(owner:string, salt:string) {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt + owner));
  return Array.from(new Uint8Array(digest), byte=>byte.toString(16).padStart(2,'0')).join('');
}

/** Compute the owner's digest before logout. Release only its still-current spot at local sign-out. */
export async function prepareSlotRelease(owner:string) {
  try {
    const slots = readSlots();
    const id = await slotId(owner,slots.salt);
    if (slots.active !== id) return;
    return () => {
      try {
        const current = readSlots();
        if (current.active !== id || current.salt !== slots.salt) return;
        const ids = current.ids.filter(entry=>entry !== id);
        if (ids.length) localStorage.setItem(storageKey,JSON.stringify({salt:slots.salt,ids,active:null}));
        else localStorage.removeItem(storageKey);
      } catch { /* A storage failure must not prevent account cleanup. */ }
    };
  } catch { /* Unavailable storage must not prevent a secure sign-out. */ }
}

export function deviceSlot(owner:string, paid:boolean, canOpen:()=>boolean, current:()=>boolean) {
  const update = async () => {
    const previous = localStorage.getItem(storageKey);
    const slots = readSlots();
    const id = await slotId(owner,slots.salt);
    // The same WebView may have finished logging out while the digest or lock was pending.
    if (!current()) return false;
    if (previous !== localStorage.getItem(storageKey)) throw new Error('Device accounts changed.');
    // A spare paid spot cannot displace another person's work after a lock.
    if (!canOpen()) return false;
    if (!paid) {
      // Keep the current owner's work on downgrade, regardless of its former slot number.
      slots.ids = [id];
    } else {
      // Older builds left anonymous slots after a full logout.
      if (slots.active === undefined) slots.ids = [];
      if (!slots.ids.includes(id)) {
        if (slots.ids.length >= 3) return false;
        slots.ids.push(id);
      }
    }
    slots.active = id;
    localStorage.setItem(storageKey,JSON.stringify(slots));
    return true;
  };
  return navigator.locks ? navigator.locks.request(storageKey,update) : update();
}

/** Inspect capacity before committing a switch. Reading must never reserve a spot. */
export async function canAddAccount(current:string, next:string, paid:boolean) {
  const slots = readSlots();
  if (!slots.active || slots.active !== await slotId(current,slots.salt)) throw new Error('Account changed');
  return !paid || slots.ids.length < 3 || slots.ids.includes(await slotId(next,slots.salt));
}

/** A redirect may only return to the account that launched it, even in the same tab. */
export function activeAssociation() {
  try { return readSlots().active ?? null; } catch { return null; }
}
