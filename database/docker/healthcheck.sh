#!/usr/bin/env bash
set -eu
# TCP avoids reporting healthy while the entrypoint's socket-only bootstrap
# server is still initializing. Check all five tables as the restricted account.
# Keep TCP: a root/socket ping would hide failed application-account provisioning.
export MYSQL_PWD="$(cat /run/secrets/mysql_app_password)"
exec mysql --protocol=TCP --host=127.0.0.1 --port=3306 \
    --user=vehicle_link_app --database=driver_monitoring_dev \
    --connect-timeout=3 --batch --skip-column-names --execute="
SELECT user_id, role, email FROM users LIMIT 0;
SELECT vehicle_id FROM vehicles LIMIT 0;
SELECT link_id, driver_id, vehicle_id, unlinked_at FROM drivervehicles LIMIT 0;
SELECT parent_driver_link_id, parent_id, driver_id FROM parentdriverlinks LIMIT 0;
SELECT invitation_id, driver_id, parent_email, status, sent_at FROM parentinvitations LIMIT 0;
" >/dev/null
