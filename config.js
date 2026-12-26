/* =====================================================================
   FORM CONFIG — the only file that changes when fields are added.
   type: text | textarea | number | date | tel | email | url | select | radio | chips | repeat
   options: list for select / radio / chips
   repeat: a list of rows the rep can add (e.g. SKUs); its own `fields`, `add` button text
   required: true   full: true (full width)   unit: text shown after a number
   title: true  → used as the entry's name in lists (inside a repeat: the row's name)
   log: true    → shown as a column in the log
   chart: true  → breakdown chart (text / choice fields), or total & average (number)
   ===================================================================== */
window.SECTIONS = [
  { title: 'Client', fields: [
    { id: 'client',   label: 'Client name',      type: 'text', required: true, full: true, title: true },
    { id: 'area',     label: 'Area',             type: 'text', log: true, chart: true },
    { id: 'address',  label: 'Address',          type: 'text' },
    { id: 'contact',  label: 'Contact person',   type: 'text' },
    { id: 'phone',    label: 'Contact phone',    type: 'tel' },
    { id: 'supplier', label: 'Current supplier', type: 'text', log: true, chart: true },
    { id: 'gap',      label: 'Market gap',       type: 'textarea', full: true, placeholder: 'What they are missing or unhappy with' }
  ]},
  { title: 'SKUs they buy', fields: [
    { id: 'skus', label: 'SKUs', type: 'repeat', add: 'Add SKU', log: true, fields: [
      { id: 'name',      label: 'SKU name',              type: 'text', title: true, required: true },
      { id: 'size',      label: 'Size',                  type: 'text', placeholder: 'e.g. 80 g' },
      { id: 'price',     label: 'Price per SKU (EGP)',   type: 'number' },
      { id: 'cons',      label: 'Avg consumption',       type: 'number' },
      { id: 'consPer',   label: 'Consumption per',       type: 'select', options: ['Day', 'Week', 'Month'], default: 'Week' },
      { id: 'packaging', label: 'Packaging',             type: 'text', placeholder: 'e.g. bag of 6' }
    ]}
  ]}
];

/* Backend (Supabase project logibake-visits). The publishable key is safe in a web page:
   all data access goes through code-checked database functions. */
window.BACKEND = {
  url: 'https://adqptzeogibyzspmtikl.supabase.co',
  key: 'sb_publishable_Zi_1CUlAHbT4JbweUc5XCw_b5iXYWcM'
};
