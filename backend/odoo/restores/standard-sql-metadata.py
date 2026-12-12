"""Read module metadata from a PostgreSQL COPY export without executing SQL."""
import json
import re
import sys
import zipfile


class MetadataInspectionRequired(RuntimeError):
    pass


def read_standard_sql_modules(archive):
    target = re.compile(
        r'^COPY\s+(?:public\.|"public"\.)?'
        r'(?:ir_module_module|"ir_module_module")'
        r'\s*\(([^\r\n]+)\)\s+FROM\s+stdin;\s*$'
    )
    any_copy = re.compile(r'^COPY\s+.+\s+FROM\s+stdin;\s*$')
    modules = {}
    columns = None
    skipping = False
    scanned = 0
    complete = False
    limit = 8 * 1024 * 1024

    with zipfile.ZipFile(archive) as bundle:
        candidates = []
        for member in bundle.infolist():
            name = member.filename
            while name.startswith('./'):
                name = name[2:]
            if name == 'dump.sql' and not member.is_dir():
                candidates.append(member)

        if len(candidates) != 1:
            raise MetadataInspectionRequired(
                'A unique root dump.sql is required.'
            )

        with bundle.open(candidates[0]) as stream:
            while True:
                raw = stream.readline(limit + 1)
                if not raw:
                    break

                scanned += len(raw)

                if scanned == len(raw) and raw.startswith(b'PGDMP'):
                    raise MetadataInspectionRequired(
                        'Custom PostgreSQL dumps need database inspection.'
                    )

                if len(raw) > limit or scanned > 2 * 1024**3:
                    raise MetadataInspectionRequired(
                        'SQL metadata scan limit reached.'
                    )

                if skipping:
                    if raw.rstrip(b'\r\n') == b'\\.':
                        skipping = False
                    continue

                try:
                    line = raw.decode('utf-8').rstrip('\r\n')
                except UnicodeError:
                    if columns is not None:
                        raise MetadataInspectionRequired(
                            'Module metadata is not UTF-8.'
                        ) from None
                    continue

                if columns is None:
                    match = target.fullmatch(line)
                    if match:
                        columns = [
                            value.strip().strip('"')
                            for value in match[1].split(',')
                        ]
                        required = {'name', 'state', 'latest_version'}
                        if (
                            len(set(columns)) != len(columns)
                            or not required.issubset(columns)
                        ):
                            raise MetadataInspectionRequired(
                                'Required module columns are missing.'
                            )
                    elif any_copy.fullmatch(line):
                        skipping = True
                    continue

                if line == '\\.':
                    complete = True
                    break

                values = line.split('\t')
                if len(values) != len(columns):
                    raise MetadataInspectionRequired(
                        'Malformed module COPY row.'
                    )

                row = dict(zip(columns, values))

                if row['state'] in {'to install', 'to upgrade', 'to remove'}:
                    raise MetadataInspectionRequired(
                        'The backup contains pending module operations.'
                    )

                if row['state'] != 'installed':
                    continue

                name = row['name']
                version = row['latest_version']

                if (
                    not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', name)
                    or not re.fullmatch(r'[A-Za-z0-9_.+\-]{1,100}', version)
                    or name in modules
                    or len(modules) >= 10000
                ):
                    raise MetadataInspectionRequired(
                        'Invalid or duplicate installed-module metadata.'
                    )

                modules[name] = version

    if not complete:
        raise MetadataInspectionRequired(
            'A complete module COPY export was not found.'
        )

    base = modules.get('base', '')
    match = re.fullmatch(r'(1[6-9]\.0|20\.0)(?:\.[A-Za-z0-9_+\-]+)*', base)
    if not match:
        raise MetadataInspectionRequired(
            'Installed base version does not confirm Odoo 16.0 through 20.0.'
        )

    return {
        'version': match.group(1),
        'modules': dict(sorted(modules.items())),
        'metadataSource': 'pg-dump-copy',
    }




if __name__ == '__main__':
    try:
        information = read_standard_sql_modules(sys.argv[1])
        print(json.dumps({
            'version': information['version'],
            'base': information['modules']['base'],
            'installedModules': len(information['modules']),
            'metadataSource': information['metadataSource'],
        }))
    except (
        MetadataInspectionRequired,
        zipfile.BadZipFile,
        OSError,
        IndexError,
    ) as error:
        print(json.dumps({'error': str(error)}))
        sys.exit(1)
