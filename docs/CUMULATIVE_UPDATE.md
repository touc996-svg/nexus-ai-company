# Cumulative Nexus local update (December 23, 2026)

This source-only overlay supersedes the earlier V2 and incremental updates through the Continuous Learning update. It contains current source, dependencies lockfile, migrations 001 (schema.sql) through 015, and tests. Browser asset version v15.

For the existing default local installation, stop Nexus and make a private backup of the project including its .nexus directory before replacing source. Do not delete .nexus, keys, or account records. The supplied upgrade-local.sh identifies the existing listener by command and project working directory before gracefully stopping it, waits for exit, creates a private local backup, applies the ZIP, installs locked dependencies, checks TypeScript, then starts local AI. It does not stop unrelated processes. Run from your existing project with an absolute ZIP path:
```sh
unzip -p "$HOME/Downloads/nexus-ai-company-cumulative-update.zip" scripts/upgrade-local.sh | bash -s -- "$HOME/Downloads/nexus-ai-company-cumulative-update.zip"
```
If a server runs in a different terminal, stop it first if the script cannot identify it. The updater assumes default local PGlite storage and a single operator; stop any other process using the database before upgrading. A custom data directory or PostgreSQL deployment needs its own consistent backup and explicit deployment/migration procedure. Keep local backup files private; they can contain credentials and personal data. No automatic downgrade or restoration is attempted. The source archive excludes data, secrets, dependency directories, configuration state, and local CSS backups. Existing local changes to shipped source files will be overwritten, but saved in the pre-upgrade backup.

After restart, hard refresh the browser. Local AI models and external integration credentials are not included. Model availability, telephony, physical passkeys, and production deployment remain dependent on operator setup.
