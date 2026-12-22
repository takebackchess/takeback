// No imports: the proxy checks link ids on every request.
/** A link's id: 128 random bits, base64url (app/api/share/route.ts). */
export const LINK_ID = /^[A-Za-z0-9_-]{22}$/;
