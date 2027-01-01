import { amount, money } from '../../shared/balancing.js'

export default function MeterWorkspace({ meterRows, pumpGroups, staff, disabled, onUpdateRow, onAssignGroup, onAddMeter, onAddGroup, onRemoveMeter }) {
  const sales = meterRows.reduce((sum, row) => sum + Math.max(0, amount(row.closing) - amount(row.opening)) * amount(row.price), 0)

  return (
    <section className="panel station-meters">
      <div className="panel-heading station-meter-heading">
        <div>
          <h2>Station meter readings</h2>
          <p>Enter every nozzle reading here, then assign each nozzle to the attendant who worked it.</p>
        </div>
        <div className="meter-actions">
          <button className="button button-outline" disabled={disabled} onClick={onAddGroup}>＋ Pump group</button>
          <button className="button button-primary" disabled={disabled} onClick={onAddMeter}>＋ Add nozzle</button>
        </div>
      </div>
      <div className="meter-help">Nozzles with the same pump group are combined as one pump. For example, assign <b>PMS 1</b> and <b>AGO 1</b> to <b>Pump 01</b>. Group settings carry into the next shift.</div>
      <div className="pump-group-assignments">
        {pumpGroups.map((group) => {
          const groupRows = meterRows.filter((row) => row.groupId === group.id)
          const nozzleAssignees = new Set(groupRows.map((row) => row.staffId).filter(Boolean))
          const inferredStaffId = groupRows.length && groupRows.every((row) => row.staffId && row.staffId === groupRows[0].staffId) ? groupRows[0].staffId : ''
          const selectedStaffId = group.staffId ?? inferredStaffId
          return <label className="pump-group-assignment" key={group.id}>
            <span className="pump-group-symbol">{group.label.replace('Pump ', 'P')}</span>
            <span><b>{group.label}</b><small>{groupRows.length} nozzle{groupRows.length === 1 ? '' : 's'}{nozzleAssignees.size > 1 ? ' · nozzle overrides' : ''}</small></span>
            <select aria-label={`${group.label} attendant assignment`} value={selectedStaffId} disabled={disabled} onChange={(event) => onAssignGroup(group.id, event.target.value)}>
              <option value="">Unassigned</option>
              {staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
        })}
      </div>
      <div className="table-scroll">
        <table className="meter-table station-meter-table">
          <thead><tr><th>NOZZLE</th><th>PUMP GROUP</th><th>PRODUCT</th><th>OPENING METER</th><th>CLOSING METER</th><th>LITRES SOLD</th><th>PRICE / L</th><th>SALES</th><th>ATTENDANT</th><th /></tr></thead>
          <tbody>
            {meterRows.map((row) => {
              const litres = Math.max(0, amount(row.closing) - amount(row.opening))
              return <tr key={row.id}>
                <td><input aria-label={`${row.label} nozzle name`} className="station-field nozzle-name" value={row.label} disabled={disabled} onChange={(event) => onUpdateRow(row.id, 'label', event.target.value)} /></td>
                <td><select aria-label={`${row.label} pump group`} value={row.groupId} disabled={disabled} onChange={(event) => onUpdateRow(row.id, 'groupId', event.target.value)}>{pumpGroups.map((group) => <option key={group.id} value={group.id}>{group.label}</option>)}</select></td>
                <td><select aria-label={`${row.label} product`} value={row.product} disabled={disabled} onChange={(event) => onUpdateRow(row.id, 'product', event.target.value)}><option>PMS</option><option>AGO</option><option>Other</option></select></td>
                <td><input aria-label={`${row.label} opening meter`} className="station-field" inputMode="decimal" value={row.opening} disabled={disabled} onChange={(event) => onUpdateRow(row.id, 'opening', event.target.value)} /></td>
                <td><input aria-label={`${row.label} closing meter`} className="station-field" inputMode="decimal" value={row.closing} disabled={disabled} onChange={(event) => onUpdateRow(row.id, 'closing', event.target.value)} /></td>
                <td className="litres-cell">{litres.toLocaleString('en-UG', { maximumFractionDigits: 2 })} L</td>
                <td><input aria-label={`${row.label} price per litre`} className="station-field price-input" inputMode="decimal" value={row.price} disabled={disabled} onChange={(event) => onUpdateRow(row.id, 'price', event.target.value)} /></td>
                <td className="sales-cell">{money(litres * amount(row.price))}</td>
                <td><select aria-label={`${row.label} attendant`} value={row.staffId} disabled={disabled} onChange={(event) => onUpdateRow(row.id, 'staffId', event.target.value)}><option value="">Unassigned</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></td>
                <td><button className="row-delete" title={`Remove ${row.label}`} disabled={disabled} onClick={() => onRemoveMeter(row.id)}>×</button></td>
              </tr>
            })}
            {meterRows.length === 0 && <tr><td className="empty-meter-row" colSpan="10">No nozzles configured yet. Add one to start entering station meter readings.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="station-meter-footer"><span>{meterRows.length} nozzle{meterRows.length === 1 ? '' : 's'} across {new Set(meterRows.map((row) => row.groupId)).size} pump group{new Set(meterRows.map((row) => row.groupId)).size === 1 ? '' : 's'}</span><b>Station sales <strong>{money(sales)}</strong></b></div>
    </section>
  )
}
