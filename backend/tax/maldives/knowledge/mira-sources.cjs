const MIRA_SOURCES = Object.freeze([
  {
    id: 'mira-official',
    name: 'Maldives Inland Revenue Authority',
    url: 'https://www.mira.gov.mv/',
    type: 'website',
  },
  {
    id: 'mira-income-tax-act',
    name: 'Income Tax Act (25/2019)',
    url: 'https://www.mira.gov.mv/Legislations/View/Incometaxact',
    type: 'legislation',
  },
  {
    id: 'mira-income-tax-regulation',
    name: 'Income Tax Regulation (2020/R-21)',
    url: 'https://www.mira.gov.mv/Legislations/View/Income-Tax-Regulation',
    type: 'regulation',
  },
  {
    id: 'mira-income-tax-act-amendments',
    name: 'Income Tax Act Amendments',
    url: 'https://www.mira.gov.mv/Legislations/Categories/24',
    type: 'index',
  },
  {
    id: 'mira-income-tax-regulation-amendments',
    name: 'Income Tax Regulation Amendments',
    url: 'https://www.mira.gov.mv/Legislations/Categories/33',
    type: 'index',
  },
  {
    id: 'mira-tax-administration-act',
    name: 'Tax Administration Act and Amendments',
    url: 'https://www.mira.gov.mv/Legislations/Categories/25',
    type: 'index',
  },
  {
    id: 'mira-tax-administration-regulation',
    name: 'Tax Administration Regulation',
    url: 'https://www.mira.gov.mv/Legislations/View/Tax-Administration-Regulation-consolidated',
    type: 'regulation',
  },
  {
    id: 'mira-form-603-25-1',
    name: 'MIRA 603 — Interim Return (25.1)',
    url: 'https://mira.gov.mv/Forms/View/interim-return-25.1',
    type: 'form',
  },
  {
    id: 'mira-form-604-25-1',
    name: 'MIRA 604 — Income Tax Return (25.1)',
    url: 'https://www.mira.gov.mv/Forms/View/income-tax-return-25.1',
    type: 'form',
  },
  {
    id: 'mira-income-tax-company-guide',
    name: 'Company Income Tax Filing Guidance',
    url: 'https://www.mira.gov.mv/Pages/View/ictcompaniesreturn',
    type: 'guidance',
  },
  {
    id: 'mira-income-tax-schedules',
    name: 'Circular — Income Tax Return Schedules',
    url: 'https://www.mira.gov.mv/ContentItems/View/schedules-income-tax-return',
    type: 'circular',
  },
]);

function registerMiraSources(db, agentId) {
  const statement = db.prepare(`
    INSERT INTO agent_knowledge_sources (
      id,
      agent_id,
      name,
      source_url,
      source_type,
      status
    )
    VALUES (?, ?, ?, ?, ?, 'pending')
    ON CONFLICT(agent_id, source_url)
    DO UPDATE SET
      name = excluded.name,
      source_type = excluded.source_type
  `);

  for (const source of MIRA_SOURCES) {
    statement.run(source.id, agentId, source.name, source.url, source.type);
  }
}

module.exports = {
  MIRA_SOURCES,
  registerMiraSources,
};
