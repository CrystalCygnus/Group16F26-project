# Group16F26-project
## Local database with Docker Desktop

Run only MySQL 8.4 in Docker on `127.0.0.1:3307`; Node/Express and Expo stay on
Windows. Native MySQL on 3306 is unchanged. Follow the complete
[Docker setup, secrets, persistence and troubleshooting guide](database/docker/README.md).
Copy `.env.docker.example` to ignored `.env.docker` and create ignored local secret
files before startup. No Docker or SQL commands are automatically run by Git/Node.

For native MySQL setup and API tests, see [backend/README.md](backend/README.md).
