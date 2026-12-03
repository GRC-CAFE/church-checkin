export function createRouter() {
  const routes = [];

  const add = (method, pattern, handler) => {
    routes.push({ method, segments: split(pattern), handler });
  };

  return {
    get: (pattern, handler) => add('GET', pattern, handler),
    post: (pattern, handler) => add('POST', pattern, handler),
    match(method, pathname) {
      const parts = split(pathname);
      for (const route of routes) {
        if (route.method !== method) continue;
        if (route.segments.length !== parts.length) continue;

        const params = {};
        let matched = true;
        for (let i = 0; i < parts.length; i += 1) {
          const segment = route.segments[i];
          if (segment.startsWith(':')) {
            params[segment.slice(1)] = decodeURIComponent(parts[i]);
          } else if (segment !== parts[i]) {
            matched = false;
            break;
          }
        }
        if (matched) return { handler: route.handler, params };
      }
      return null;
    },
  };
}

function split(value) {
  return value.split('/').filter(Boolean);
}
