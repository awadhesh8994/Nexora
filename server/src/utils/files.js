import { env } from '../config/env.js';

/** Only URLs that we produced ourselves may be attached to messages or used as avatars. */
export const isOurFileUrl = (url) =>
  typeof url === 'string' && url.length < 300 && (/^\/uploads\/[a-f0-9]{24}\.[a-z0-9]{2,5}$/.test(url) || (!!env.s3.publicUrl && url.startsWith(env.s3.publicUrl + '/')));
