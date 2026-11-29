// asidomains.xyz (and www.) -> asinames.xyz, permanent, path + query preserved.
export default {
  fetch(req) {
    const u = new URL(req.url);
    return Response.redirect(`https://asinames.xyz${u.pathname}${u.search}`, 301);
  },
};
