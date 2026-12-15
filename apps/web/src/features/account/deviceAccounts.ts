// Only salted digests are kept across logout. They cannot restore a session, grant a plan,
// reveal the prior email, or let another account read the prior owner's local draft.
const storageKey = 'vayad.accountSlots.v1';
interface Slots {salt:string; ids:string[]}

function readSlots():Slots {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return {salt:crypto.randomUUID(),ids:[]};
  const slots = JSON.parse(raw) as Slots;
  if (typeof slots?.salt !== 'string' || !Array.isArray(slots.ids) || slots.ids.length > 3 ||
    !slots.ids.every(id=>typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))) throw new Error('Unavailable');
  return slots;
}

async function updateSlots(owner:string, limit:number, remove:boolean) {
  const slots = readSlots();
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(slots.salt + owner));
  const id = Array.from(new Uint8Array(digest), byte=>byte.toString(16).padStart(2,'0')).join('');
  const index = slots.ids.indexOf(id);
  if (remove) slots.ids = slots.ids.filter(entry=>entry !== id);
  else if (index !== -1) return index < limit;
  else {
    if (slots.ids.length >= limit) return false;
    slots.ids.push(id);
  }
  localStorage.setItem(storageKey,JSON.stringify(slots));
  return true;
}

export function deviceSlot(owner:string, paid:boolean, remove=false) {
  const update = () => updateSlots(owner,paid ? 3 : 1,remove);
  return navigator.locks ? navigator.locks.request(storageKey,update) : update();
}
