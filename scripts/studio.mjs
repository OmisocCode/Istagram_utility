// Starts the site (Vite) and the local server (bot + CURIOSITY) together; Ctrl+C stops both.
// If the server crashes it is restarted, so the site stays up.
import { spawn } from 'node:child_process'

let stopping = false
let server
const startServer = () => {
  server = spawn('node', ['server/index.ts'], { stdio: 'inherit' })
  server.on('exit', (code) => {
    if (stopping) return
    console.log(`\n[studio] il server si è chiuso (codice ${code}): lo riavvio tra 2 s…`)
    setTimeout(startServer, 2000)
  })
}
startServer()
const vite = spawn('npx', ['vite', ...process.argv.slice(2)], { stdio: 'inherit' })

const stop = () => {
  stopping = true
  server.kill('SIGTERM')
  vite.kill('SIGTERM')
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
vite.on('exit', (code) => {
  stop()
  process.exitCode = code ?? 0
})
