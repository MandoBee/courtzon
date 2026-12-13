FROM mysql:8.0

COPY baseline/001_courtzon_v3.sql /docker-entrypoint-initdb.d/001_schema.sql
COPY seeds/001_baseline.sql /docker-entrypoint-initdb.d/002_seed.sql

# CZ-035-B: make the file-based root password authoritative when both the
# legacy variable and *_FILE are present during migration.
COPY docker-entrypoint-wrapper.sh /usr/local/bin/courtzon-mysql-entrypoint.sh
RUN chmod +x /usr/local/bin/courtzon-mysql-entrypoint.sh
ENTRYPOINT ["/usr/local/bin/courtzon-mysql-entrypoint.sh"]
