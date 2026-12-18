import { Box, Table } from '@mantine/core';
import { cellText, type Cell, type ParamTable } from './paramTables';
import { RowLabel } from './RowLabel';

/** The sticky first column (RTL: pinned to the right edge), as in the technology table. */
const FIRST_COLUMN = { position: 'sticky', right: 0, zIndex: 1, background: 'var(--mantine-color-body)' } as const;
/** A title on two lines: the unit in parentheses goes below the name ("עלות הון ($/kW)" → "עלות הון" / "($/kW)"). */
const twoLines = (h: string) => h.replace(' (', '\n(');
/** Numbers and ids (no Hebrew) are written left to right, and stay right-aligned like the rest of the column. */
const isLtr = (c: Cell) => c !== null && (typeof c === 'number' || !/[֐-׿]/.test(c));

/**
 * A `ParamTable` in the same style as the technology table in "model assumptions": row borders only, small headers,
 * a sticky first column (with the row icon when the table has them). Texts and values are right-aligned, and the table
 * is only as wide as its content (a small table doesn't stretch across the page).
 */
export function ParamTableView({
  table,
  twoLineHead = false,
  boldLastRow = false,
}: {
  table: ParamTable;
  /** Titles on two lines (many columns). */
  twoLineHead?: boolean;
  /** The last row (a total) in bold. */
  boldLastRow?: boolean;
}) {
  return (
    <Box style={{ overflow: 'auto', maxHeight: 460 }}>
      <Table withRowBorders verticalSpacing={2} horizontalSpacing={6} stickyHeader style={{ width: 'max-content' }}>
        <Table.Thead>
          <Table.Tr>
            {table.head.map((h, i) => (
              <Table.Th
                key={i}
                style={{
                  whiteSpace: twoLineHead ? 'pre-line' : 'nowrap',
                  fontSize: 11,
                  textAlign: 'right',
                  verticalAlign: 'bottom',
                  minWidth: i === 0 ? 120 : 56,
                  ...(i === 0 ? { ...FIRST_COLUMN, zIndex: 2 } : {}),
                }}
              >
                {twoLineHead ? twoLines(h) : h}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {table.rows.map((row, r) => (
            <Table.Tr key={r} fw={boldLastRow && r === table.rows.length - 1 ? 700 : undefined}>
              {row.map((c, i) => (
                <Table.Td
                  key={i}
                  fz="xs"
                  style={{
                    whiteSpace: 'nowrap',
                    textAlign: 'right',
                    ...(i === 0 ? FIRST_COLUMN : {}),
                    ...(isLtr(c) ? { direction: 'ltr' } : {}),
                  }}
                >
                  {i === 0 && table.rowIcons ? <RowLabel icon={table.rowIcons[r]!} label={cellText(c)} /> : cellText(c)}
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Box>
  );
}
