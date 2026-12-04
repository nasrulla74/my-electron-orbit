const { validateLine } = require('../sales/sales-validation.cjs');

const { calculateTransaction } = require('../calculations/transaction-calculator.cjs');

function createInvoiceLineService(db) {
  function getService(companyId, serviceId) {
    return (
      db
        .prepare(
          `
      SELECT *
      FROM business_services
      WHERE company_id = ?
      AND id = ?
    `,
        )
        .get(companyId, serviceId) || null
    );
  }

  function getPrice(companyId, serviceId, currency) {
    const result = db
      .prepare(
        `
      SELECT sale_price_minor
      FROM business_service_prices
      WHERE company_id = ?
      AND service_id = ?
      AND currency = ?
    `,
      )
      .get(companyId, serviceId, currency);

    return result?.sale_price_minor ?? null;
  }

  function prepare(companyId, currency, inputLines, existingLines = []) {
    if (!Array.isArray(inputLines) || !inputLines.length || inputLines.length > 1000) {
      throw new Error('Add between 1 and 1000 invoice lines.');
    }

    const lines = inputLines.map((input, index) => {
      const data = validateLine(input);

      const existing = existingLines.find(
        (line) => line.id === input.id && line.service_id === data.service_id,
      );

      if (data.service_id) {
        const service = getService(companyId, data.service_id);

        if (!service) {
          throw new Error('Product or service not found.');
        }

        if (!existing && (service.status !== 'active' || !service.sale_enabled)) {
          throw new Error(`${service.name} is not available for sale.`);
        }

        data.service_code = existing?.service_code ?? service.code;

        data.service_name = data.service_name || existing?.service_name || service.name;

        data.description = data.description ?? existing?.description ?? service.description;

        data.unit_of_measure =
          input.unit_of_measure || existing?.unit_of_measure || service.unit_of_measure;

        if (data.unit_price_minor === null) {
          data.unit_price_minor = getPrice(companyId, service.id, currency);
        }
      }

      if (!data.service_name) {
        throw new Error('Invoice line name is required.');
      }

      if (data.unit_price_minor === null) {
        throw new Error(`Enter a ${currency} price for ${data.service_name}.`);
      }

      return {
        position: index + 1,
        ...data,
      };
    });

    return calculateTransaction(lines);
  }

  return {
    prepare,
  };
}

module.exports = {
  createInvoiceLineService,
};
