# Creates only project-specific local roles/database. Never modifies other databases.
import subprocess,secrets,pathlib
password=secrets.token_hex(24)
def psql(sql): return subprocess.run(['psql','postgres','-v','ON_ERROR_STOP=1','-Atc',sql],check=True,capture_output=True,text=True).stdout.strip()
if psql("SELECT 1 FROM pg_database WHERE datname='typing_center_erp'"): raise SystemExit('Project database exists; use existing .env or configure manually.')
psql(f"CREATE ROLE typing_erp_app LOGIN PASSWORD '{password}' NOSUPERUSER NOBYPASSRLS")
psql('CREATE DATABASE typing_center_erp')
user=psql('SELECT current_user')
pathlib.Path('.env').write_text(f'DATABASE_URL="postgresql://typing_erp_app:{password}@localhost:5432/typing_center_erp"\nDIRECT_DATABASE_URL="postgresql://{user}@localhost:5432/typing_center_erp"\nAUTH_SECRET="{secrets.token_hex(32)}"\nAPP_URL="http://localhost:3000"\n')
print('Created isolated project database and non-privileged runtime role; credentials saved in ignored .env.')
