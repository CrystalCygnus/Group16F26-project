# 车辆关联后端：MySQL 开发配置

此版本使用 MySQL 持久化关联，但身份认证和授权尚未实现。
客户端仍能指定 driverId，只适用于本地开发，不代表 User Story #28 完成。

## 1. 配置专用应用账号（手动操作）

先在 Workbench 以管理员连接确认数据库为 driver_monitoring_dev，三张表使用
InnoDB。打开 ../database/app-user.sql 阅读后，单独执行 CREATE USER。
它会在本机结果中显示随机生成的密码；不要发送到聊天或提交到 Git。
若账号已存在，停止并检查权限，不要覆盖账号。
再分别执行 GRANT，最后执行 SHOW GRANTS 验证。
脚本只授予此接口所需的列权限；UPDATE(user_id) 用于 FOR UPDATE 锁定读取，
接口不会修改 users。应用不能读取 password_hash、删除数据、修改表或授权。

## 2. 配置本地环境

backend/.env 已被 .gitignore 忽略。若文件不存在，可复制 .env.example 为 .env。
仅在本机编辑器中把 DB_PASSWORD 填成上述专用账号密码；包含 # 等符号时使用
双引号包围整个密码。不要使用 root，不要修改 DB_NAME 为旧数据库名。
不需要重新运行 schema.sql 或 seed.sql，也不需要清空已有记录。

DB_HOST=127.0.0.1 对应本地 TCP 连接；账号授权限定 localhost。
若出现账号主机不匹配，应由管理员核对实际匹配账号，不要扩大为 '%'。

## 3. 启动与测试

在 backend 目录运行 npm start。修改 .env 后需要重新启动服务。
另一个 PowerShell 窗口先执行：

```powershell
Invoke-RestMethod http://localhost:3000/api/health
```

此接口只检查 HTTP 服务，返回 ok 不代表 MySQL 已连接。

先在 Workbench 查询真实测试 ID：

```sql
SELECT user_id, role FROM driver_monitoring_dev.users
WHERE email = 'alex.driver@example.test';
SELECT vehicle_id FROM driver_monitoring_dev.vehicles
WHERE plate_number = 'DEMO-0028';
```

将下面的 1 和 10 替换为查询结果。POST 会新增真实测试关联：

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

第一次尚无有效关联时返回 201，包含 linkId、driverId、vehicleId 和 active。
再次运行相同请求应返回 409；如果之前已经存在有效关联，第一次也会是 409。
不修改或删除旧记录以强求 201。
无效 ID 格式返回 400，司机或车辆不存在返回 404，用户角色不是精确的 Driver
返回 422，数据库配置/连接/查询失败返回 503。503 时先检查服务、配置和权限，
不要连续重试；连接在 COMMIT 附近中断时，写入结果可能不确定，应先 SELECT 核对。

在管理员 Workbench 连接验证（替换下面的两个 ID）：

```sql
SELECT link_id, driver_id, vehicle_id, linked_at, unlinked_at
FROM driver_monitoring_dev.drivervehicles
WHERE driver_id = 1 AND vehicle_id = 10;

SELECT COUNT(*) AS active_count
FROM driver_monitoring_dev.drivervehicles
WHERE driver_id = 1 AND vehicle_id = 10 AND unlinked_at IS NULL;
```

成功后 active_count 应为 1。重启 Node 服务后重复 POST 应仍返回 409，
这可验证数据保存在 MySQL 中。若已有重复数据，不自动清理，应先调查。

## 4. 实现原理和验证范围

db.js 通过 dotenv 加载自身目录的 .env，按需创建 mysql2/promise 连接池。
server.js 保留 HTTP 校验与状态码；vehicle-links.js 负责数据库事务。
每个事务使用同一个连接，先锁 users 的司机行，再检查车辆和有效关联。
同一司机的请求会依次获得锁，后一个请求看到前一个已提交的关联并返回 409。
execute(sql, params) 的 ? 占位符将 ID 与 SQL 分开传递。
成功才 commit；错误 rollback；最后 release 归还连接。

该防重复策略要求所有写入者遵循先锁司机的顺序，并依赖 InnoDB。
现有表没有有效关联唯一约束，绕过 API 的直接 SQL 写入不受此策略保护。
没有迁移或改变现有表。未来如增加其他写入入口，应统一锁定规则或另行设计
数据库唯一约束迁移。

运行 `node --test vehicle-links.test.js` 可执行不连接 MySQL 的自动测试。
模拟测试覆盖业务分支、提交/回滚和 HTTP 健康检查；真实数据库连接、账号权限、
并发重复请求及重启后的持久化必须在配置本机账号后验证。
