import sequelize from '../src/db/config.js';

const fixDataCollectorsUniqueIndex = async () => {
  try {
    const [indexes] = await sequelize.query('SHOW INDEX FROM datacollectors');

    const uniqueOnUsernameOnly = [...new Set(
      indexes
        .filter(index => index.Non_unique === 0 && index.Column_name === 'username')
        .map(index => index.Key_name)
    )].filter(keyName => keyName !== 'uq_datacollectors_username_formId');

    for (const keyName of uniqueOnUsernameOnly) {
      await sequelize.query(`ALTER TABLE datacollectors DROP INDEX \`${keyName}\``);
      console.log(`Dropped unique index: ${keyName}`);
    }

    const [updatedIndexes] = await sequelize.query('SHOW INDEX FROM datacollectors');
    const hasCompositeUnique =
      updatedIndexes.some(
        index =>
          index.Non_unique === 0 &&
          index.Key_name === 'uq_datacollectors_username_formId' &&
          index.Column_name === 'username'
      ) &&
      updatedIndexes.some(
        index =>
          index.Non_unique === 0 &&
          index.Key_name === 'uq_datacollectors_username_formId' &&
          index.Column_name === 'formId'
      );

    if (!hasCompositeUnique) {
      await sequelize.query(
        'ALTER TABLE datacollectors ADD UNIQUE KEY uq_datacollectors_username_formId (username, formId)'
      );
      console.log('Added composite unique index: uq_datacollectors_username_formId (username, formId)');
    }

    const [finalIndexes] = await sequelize.query('SHOW INDEX FROM datacollectors');
    const finalUniqueIndexes = finalIndexes
      .filter(index => index.Non_unique === 0)
      .map(index => ({
        key: index.Key_name,
        column: index.Column_name,
        sequence: index.Seq_in_index
      }));

    console.log('Final unique indexes:', finalUniqueIndexes);
    console.log('Schema fix completed successfully.');
    process.exit(0);
  } catch (error) {
    console.error('Schema fix failed:', error.message);
    process.exit(1);
  } finally {
    await sequelize.close();
  }
};

fixDataCollectorsUniqueIndex();