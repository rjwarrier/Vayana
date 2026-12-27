import { start } from '../../src/ui/app.tsx'

// The real app, talking to the fake GitHub on the port in the address (see vite.config.ts).
start(document.getElementById('app')!, `${location.origin}/api/${location.search.slice(1)}`)
