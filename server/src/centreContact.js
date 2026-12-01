export const CONTACT_UNAVAILABLE = 'Not available';
export const CONTACT_POLICY = 'optional_if_unavailable_v1';
const placeholders=new Set(['','n/a','n.a.','na','none','null','nil','not available','not provided','not collected','unavailable','no contact','no contact available']);
const legacy=/^(?:(?:contact(?: number)?|phone(?: number)?|telephone(?: number)?) (?:is )?)?(?:not (?:provided|available|collected)|unavailable)(?: (?:in|from) openstreetmap)?[.]?$/i;

export function contactValue(value) {
  const actual=value==null?'':String(value).trim();
  const label=actual.replace(/\s+/g,' ').toLowerCase();
  return placeholders.has(label)||legacy.test(label)?CONTACT_UNAVAILABLE:actual;
}

export const contactUnavailable=value=>contactValue(value)===CONTACT_UNAVAILABLE;
