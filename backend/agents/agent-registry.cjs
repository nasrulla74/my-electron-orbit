const fs = require('node:fs');
const path = require('node:path');

const { registerMiraSources } = require('../tax/maldives/knowledge/mira-sources.cjs');

const ACCOUNTANT_AGENT_ID = 'appeul-accountant-odoo';

function getBuiltinAgents() {
  const systemPrompt = fs
    .readFileSync(path.join(__dirname, 'prompts', 'appeul-accountant-odoo.md'), 'utf8')
    .trim();

  return [
    {
      id: ACCOUNTANT_AGENT_ID,
      name: 'Appeul Accountant',
      description:
        'Specialist in Odoo accounting, multi-company financial management, bank reconciliation and Maldives tax compliance.',
      system_prompt: systemPrompt,
      jurisdiction: 'Maldives',
      version: '1.0.0',
      is_builtin: 1,
    },
  ];
}

function registerBuiltinAgents(db) {
  const statement = db.prepare(`
    INSERT INTO agents (
      id,
      name,
      description,
      system_prompt,
      jurisdiction,
      version,
      is_builtin
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)

    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      system_prompt = excluded.system_prompt,
      jurisdiction = excluded.jurisdiction,
      version = excluded.version,
      updated_at = CURRENT_TIMESTAMP
  `);

  for (const agent of getBuiltinAgents()) {
    statement.run(
      agent.id,
      agent.name,
      agent.description,
      agent.system_prompt,
      agent.jurisdiction,
      agent.version,
      agent.is_builtin,
    );
  }

  // Register knowledge sources only after the agent exists.

  registerMiraSources(db, ACCOUNTANT_AGENT_ID);
}

module.exports = {
  ACCOUNTANT_AGENT_ID,
  getBuiltinAgents,
  registerBuiltinAgents,
};
