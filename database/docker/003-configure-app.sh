#!/usr/bin/env bash
# Official-image init hook; explicit recovery mode repairs ONLY a missing account.
# Do not enable tracing: credentials must never be printed.
set -eo pipefail
if ! declare -F docker_process_sql >/dev/null; then
    source /usr/local/bin/docker-entrypoint.sh
    docker_setup_env mysqld
fi
configure_driver_safety_app() {
    local mode="${1:-init}" app_password escaped_password table_count account_count
    case "$mode" in
        init|--repair-missing-app-account|--check-only) ;;
        *) echo 'Unsupported account setup mode.' >&2; return 1 ;;
    esac
    app_password="$(cat /run/secrets/mysql_app_password)"
    # Permit existing locally chosen passwords; do not impose a new minimum
    # length that leaves a freshly initialized volume without its app account.
    # Printable ASCII only, with optional trailing LF. Reject BOM/CR/NUL safely.
    if [[ "$(LC_ALL=C tr -d '\040-\176\n' < /run/secrets/mysql_app_password | wc -c)" -ne 0 ]] ||
       [[ -z "$app_password" ]] || [[ "$app_password" == *$'\n'* ]]; then
        echo 'Application secret must be nonempty printable ASCII (optional trailing LF, no BOM/CR/NUL).' >&2
        return 1
    fi
    if [[ "${DOCKER_DEMO_SEED:-0}" != 0 && "${DOCKER_DEMO_SEED:-0}" != 1 ]]; then
        echo 'DOCKER_DEMO_SEED must be 0 or 1.' >&2
        return 1
    fi
    table_count="$(docker_process_sql --batch --skip-column-names --execute="SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='driver_monitoring_dev' AND TABLE_TYPE='BASE TABLE' AND TABLE_NAME IN ('users','vehicles','drivervehicles','parentdriverlinks','parentinvitations');")"
    account_count="$(docker_process_sql --batch --skip-column-names --execute="SELECT COUNT(*) FROM mysql.user WHERE User='vehicle_link_app';")"
    if [[ "$mode" == --check-only ]]; then
        printf 'secret_format=valid required_table_count=%s app_account_count=%s\n' "$table_count" "$account_count"
        return 0
    fi
    if [[ "$table_count" != 5 || "$account_count" != 0 ]]; then
        echo 'STOP: require five existing tables and no vehicle_link_app account at any Host. Inspect before repair.' >&2
        return 1
    fi
    if [[ "$mode" == init ]]; then
        local phase2_count
        phase2_count="$(docker_process_sql --batch --skip-column-names --execute="SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='driver_monitoring_dev' AND TABLE_TYPE='BASE TABLE' AND TABLE_NAME IN ('trips','tripdata','drivingscores','consentrecords');")"
        if [[ "$phase2_count" != 4 ]]; then
            echo 'STOP: fresh installation requires all four Phase 2 tables before app provisioning.' >&2
            return 1
        fi
    fi
    # NO_BACKSLASH_ESCAPES + doubled quotes preserves printable passwords exactly,
    # including quotes/backslashes; neither password nor CREATE is sent as argv.
    escaped_password="${app_password//\'/\'\'}"
    docker_process_sql <<SQL
SET SESSION sql_mode = 'NO_BACKSLASH_ESCAPES';
CREATE USER 'vehicle_link_app'@'%' IDENTIFIED BY '${escaped_password}';
SQL
    unset app_password escaped_password
    sed "s/'vehicle_link_app'@'localhost'/'vehicle_link_app'@'%'/g" \
        /opt/driver-safety/current-features.sql | docker_process_sql
    # Recovery never seeds or reruns schema, even if first-start seed was enabled.
    if [[ "$mode" == init && "${DOCKER_DEMO_SEED:-0}" == 1 ]]; then
        docker_process_sql < /opt/driver-safety/local-demo.sql
    fi
}
# Sourced entrypoint hooks inherit the entrypoint's positional arguments;
# only standalone invocation may interpret an explicit recovery mode.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
    configure_driver_safety_app "${1:-init}"
else
    configure_driver_safety_app init
fi
unset -f configure_driver_safety_app
