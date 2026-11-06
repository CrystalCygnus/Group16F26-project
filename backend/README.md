# Vehicle Linking and Unlinking Backend: MySQL Development Setup

This version persists links in MySQL, but authentication and authorization are unfinished.
Clients can still supply driverId. This is for local development only and does not complete User Story #28.
UC-10 / User Story #31 uses the same development-only identity convention: matching a supplied
driverId to a database row does NOT securely authenticate the caller.

## 1. Configure a Dedicated Application Account (Manual Steps)

Connect as an administrator in Workbench and confirm that driver_monitoring_dev uses InnoDB for all three tables.
Review ../database/app-user.sql and run CREATE USER separately. Its result displays a randomly generated password locally.
Do not share the password in chat or commit it to Git. If the account already exists, stop and inspect its privileges instead of overwriting it.
Run each GRANT separately, then verify with SHOW GRANTS. Only the required column privileges are granted.
UPDATE(user_id) is needed for FOR UPDATE locking reads; the API does not update users.
The application cannot read password_hash, delete data, alter tables, or grant privileges.

## 2. Configure the Local Environment

backend/.env is ignored by .gitignore. If missing, copy .env.example to .env.
Enter the dedicated account password as DB_PASSWORD only in your local editor. Use double quotes around passwords containing characters such as #.
Do not use root or change DB_NAME to the old database name. You do not need to rerun schema.sql or seed.sql or clear existing records.

DB_HOST=127.0.0.1 uses local TCP; the account is restricted to localhost.
If host matching fails, ask an administrator to check the matched account instead of broadening it to '%'.

## 3. Start and Test the Server

Run npm start from backend. Restart the server after changing .env.
In another PowerShell window, run:

```powershell
Invoke-RestMethod http://localhost:3000/api/health
```

This endpoint checks only HTTP availability. An ok response does not confirm a MySQL connection.

First query the actual test IDs in Workbench:

```sql
SELECT user_id, role FROM driver_monitoring_dev.users
WHERE email = 'alex.driver@example.test';
SELECT vehicle_id FROM driver_monitoring_dev.vehicles
WHERE plate_number = 'DEMO-0028';
```

Replace 1 and 10 below with the returned IDs. This POST inserts a real test association:

```powershell
$body = @{ driverId = 1; vehicleId = 10 } | ConvertTo-Json
try {
    $response = Invoke-WebRequest -UseBasicParsing `
        -Uri http://localhost:3000/api/vehicle-links `
        -Method Post -ContentType 'application/json' -Body $body
    [int]$response.StatusCode
    $response.Content
} catch {
    if ($null -ne $_.Exception.Response) {
        [int]$_.Exception.Response.StatusCode
        $_.ErrorDetails.Message
    } else {
        throw
    }
}
```

If no active link exists, the first request returns 201 with linkId, driverId, vehicleId, and active.
Repeating the request returns 409; if a link already exists, the first request also returns 409.
Do not modify or delete existing records merely to obtain 201.
Invalid ID formats return 400; missing drivers or vehicles return 404; a role other than exactly Driver returns 422.
Database configuration, connection, or query failures return 503. Check the service, configuration, and privileges before retrying.
If a connection fails near COMMIT, the write outcome may be uncertain; verify records with SELECT first.

Verify with an administrator connection in Workbench (replace both IDs below):

```sql
SELECT link_id, driver_id, vehicle_id, linked_at, unlinked_at
FROM driver_monitoring_dev.drivervehicles
WHERE driver_id = 1 AND vehicle_id = 10;

SELECT COUNT(*) AS active_count
FROM driver_monitoring_dev.drivervehicles
WHERE driver_id = 1 AND vehicle_id = 10 AND unlinked_at IS NULL;
```

After success, active_count should be 1. Restart Node and repeat the POST; it should still return 409,
confirming MySQL persistence. Investigate existing duplicates rather than automatically deleting them.

## 4. Implementation and Verification Scope

db.js uses dotenv to load .env from its own directory and creates a mysql2/promise pool on demand.
server.js handles HTTP validation and status codes; vehicle-links.js handles transactions.
Each transaction uses one connection, locks the driver row in users first, then checks the vehicle and active links.
Requests for the same driver acquire the lock in sequence; a later duplicate sees the committed link and returns 409.
The ? placeholders in execute(sql, params) keep IDs separate from SQL text.
Commit on success, roll back on errors, and finally release the connection to the pool.

This duplicate-prevention strategy requires InnoDB and every writer to lock the driver first.
The existing table has no active-link unique constraint, so direct SQL writes that bypass the API are not protected.
No existing tables have been migrated or altered. Future write paths must follow the same locking rules
or use a separately designed migration that adds an appropriate unique constraint.

Run `node --test vehicle-links.test.js` for automated tests without connecting to MySQL.
Mock tests cover business branches, commit/rollback behavior, and HTTP health checks. Real connectivity, privileges,
concurrent duplicate requests, and persistence after restart must be verified after configuring the local account.

## 5. UC-10 解除车辆关联（User Story #31）

### 代码对应任务

- Task #32：`server.js` 新增 `DELETE /api/vehicle-links/:linkId`。URL 中传关联编号，JSON 中传数字类型的 `driverId`。
- Task #33：`vehicle-links.js` 的 `unlinkVehicle` 复用 `db.js` 创建的连接池，在事务中更新 `drivervehicles.unlinked_at = CURRENT_TIMESTAMP`。
- 保留原来的关联记录和 `link_id`，没有删除或修改历史行程，也没有创建数据库或更改表结构。
- `verify-vehicle-link.js` 使用同一个数据库连接配置，只查询关联记录，便于验证 MySQL 持久化。

**目前只能用于本地开发。** 请求中的 `driverId` 是调用者自行填写的。接口检查数据库里的关联是否属于这个编号，
但不能证明调用者就是该驾驶员。正式使用时必须从登录会话或已验证的令牌获取驾驶员身份，不能信任请求体中的编号。

### 先补充现有应用账户的权限

原有 `database/app-user.sql` 只授权了查询和新增关联，没有授权更新关联。
请在本地 MySQL Workbench 使用管理员连接执行 `backend/unlink-permissions.sql` 中的这一条语句：

```sql
GRANT UPDATE (unlinked_at)
    ON driver_monitoring_dev.drivervehicles TO 'vehicle_link_app'@'localhost';
```

只增加更新 `unlinked_at` 的权限；不需要重新运行 `CREATE USER`、`schema.sql` 或 `seed.sql`。
不需要把管理员密码写入后端。执行后重启后端，让连接池重新建立连接。
如果没有这项权限，解除接口会返回 503；安全日志可能显示 `ER_TABLEACCESS_DENIED_ERROR` 或 `ER_COLUMNACCESS_DENIED_ERROR`。

### 请求与返回值

```http
DELETE /api/vehicle-links/7
Content-Type: application/json

{"driverId":1}
```

这里 `7` 是 `link_id`，不是 `vehicle_id`。成功返回 200：

```json
{
  "message": "Vehicle unlinked successfully.",
  "link": { "linkId": 7, "driverId": 1, "vehicleId": 10, "active": false }
}
```

| HTTP 状态 | 含义 |
| --- | --- |
| 200 | 已提交事务，关联已解除 |
| 400 | 参数不合法或 JSON 错误；ID 必须为 1 到 4294967295 的整数，driverId 不能是字符串 |
| 404 | 驾驶员不存在，或找不到属于该驾驶员的关联；不泄露其他驾驶员的关联是否存在 |
| 409 | 关联已经解除，重复请求不会刷新解除时间 |
| 422 | 指定用户的角色不是 Driver |
| 503 | 数据库连接、权限或事务失败；响应不包含 SQL 或凭据 |

如果连接恰好在提交事务时中断，503 不一定意味着数据库完全没有更新。先查询持久化结果再决定是否重试。

### PowerShell 测试步骤

先在一个 PowerShell 窗口启动或重启后端：

```powershell
Set-Location 'D:\sofeware ide\repos\drivesafe\Group16F26-project\backend'
npm start
```

在 Workbench 中选择一个可以解除的**测试关联**，确认其 `unlinked_at` 为 NULL：

```sql
SELECT link_id, driver_id, vehicle_id, linked_at, unlinked_at
FROM driver_monitoring_dev.drivervehicles
WHERE unlinked_at IS NULL;
```

另开 PowerShell 窗口，运行下面代码。它会让你输入实际测试 ID，避免误用示例编号。
以下请求会真正解除所选关联；历史记录保留。

```powershell
Set-Location 'D:\sofeware ide\repos\drivesafe\Group16F26-project\backend'
$driverId = [long](Read-Host '输入测试关联的 driver_id')
$linkId = [long](Read-Host '输入要解除的 link_id（不是 vehicle_id）')
$body = @{ driverId = $driverId } | ConvertTo-Json
$uri = "http://localhost:3000/api/vehicle-links/$linkId"

# 健康检查。它只说明 HTTP 服务运行正常，不代表数据库权限正确。
Invoke-RestMethod 'http://localhost:3000/api/health'

# 解除前：应看到 active = 1、unlinked_at = null。
node .\verify-vehicle-link.js $driverId $linkId

# 同时兼容 Windows PowerShell 5 和 PowerShell 7 的错误状态显示。
function Invoke-UnlinkTest {
    try {
        $result = Invoke-WebRequest -UseBasicParsing -Uri $uri `
            -Method Delete -ContentType 'application/json' -Body $body
        [int]$result.StatusCode
        $result.Content
    } catch {
        if ($null -ne $_.Exception.Response) {
            [int]$_.Exception.Response.StatusCode
            $_.ErrorDetails.Message
        } else {
            throw
        }
    }
}

# 第一次：预期 200，active = false。
Invoke-UnlinkTest

# 直接读取 MySQL：记录仍存在，active = 0，unlinked_at 有时间。
node .\verify-vehicle-link.js $driverId $linkId

# 第二次：预期 409，已经不是活动关联。
Invoke-UnlinkTest

# 再读 MySQL：同一个 link_id 仍存在，解除时间不应改变。
node .\verify-vehicle-link.js $driverId $linkId
```

然后在服务器窗口按 Ctrl+C，再运行 `npm start`。回到测试窗口重新运行：

```powershell
Invoke-UnlinkTest                              # 仍然是 409
node .\verify-vehicle-link.js $driverId $linkId # 仍然是 active = 0
```

查询脚本直接读取 MySQL，重启 Node 后结果仍然存在，说明状态没有只保存在 Node 内存中。
也可以在 Workbench 使用实际编号执行以下查询，检查原有记录和 `linked_at` 仍保留：

```sql
SELECT link_id, driver_id, vehicle_id, linked_at, unlinked_at
FROM driver_monitoring_dev.drivervehicles
WHERE link_id = 7 AND driver_id = 1;
```

### 为什么并发请求不会同时成功

每个事务都在同一连接上先锁定 `users` 中的驾驶员记录，再锁定属于该驾驶员的关联记录。
这与现有 Link Vehicle 接口的锁顺序一致。同一驾驶员的写入请求会依次处理。
第二个解除请求在等待结束后会读到新的 `unlinked_at`，因此返回 409。
UPDATE 本身也带有 `driver_id` 和 `unlinked_at IS NULL` 条件，并检查恰好更新一行。
全部 SQL 参数通过 `execute(sql, params)` 绑定。

这套规则要求 InnoDB，并要求其他写入路径也遵循相同的锁顺序。直接 SQL 写入不属于这些 API 的协调范围。

### 开始新行程的保护及当前限制

当前仓库后端只有健康检查、关联、解除关联接口；现有数据库脚本只定义了 users、vehicles 和 drivervehicles。
目前没有后端的开始行程接口或行程表。手机端自行开始录制，这次没有修改 `DriverSafetyApp/`。
因此**目前不能宣称已经阻止手机端本地开始录制**。

后端已提供 `withActiveVehicleLink(pool, driverId, linkId, operation)`，供后续开始行程接口复用：

1. 验证请求参数，并在将来从真实身份认证中获取 driverId。
2. 调用 `withActiveVehicleLink`；它检查用户角色、关联归属及活动状态。
3. 在传入的 `operation(connection, link)` 中，使用给定的 connection 写入新行程，关联到 `link.link_id`。
4. 等待整个函数完成后再返回成功。回调不能另开连接、提前提交或只启动一个未等待的后台写入。

解除关联已经完成时，函数返回 409，根本不会调用行程写入操作。
如果开始行程先取得锁，则它先提交，解除关联随后执行；这条已开始的行程作为历史记录保留。
如果解除先取得锁，后来的开始行程会被拒绝。不能先单独查询活动状态，再脱离事务创建行程，否则会出现并发漏洞。
后续真正的开始行程接口必须接入这个检查；一个未调用的辅助函数无法保护其他代码路径。

### 自动化测试与实际验证范围

```powershell
npm test
```

测试覆盖原有 Link Vehicle、健康检查，以及解除成功、无效参数、其他驾驶员的关联、重复解除、角色错误、
数据库失败、回滚、连接清理和安全错误响应。还用内存锁模拟验证了两个解除请求及解除与开始行程之间的顺序。
这些测试不会改动真实数据库，也不是 MySQL 并发集成测试。

本次本地检查确认现有 MySQL 可连接、表为 InnoDB；零匹配 UPDATE 的权限检查返回权限不足。
因此真实 UPDATE、重复解除和重启后的持久化仍需要在授予上述权限后按步骤验证。
