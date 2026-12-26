-- Creates an isolated test database on fresh PostgreSQL volume initialization
-- so integration tests never touch the development `krikbuzz` database.
CREATE DATABASE krikbuzz_test;
