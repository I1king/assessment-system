const XLSX = require('xlsx');
const Database = require('better-sqlite3');
const path = require('path');

const db = new Database('assessment.db');

console.log('Импортирую шаблоны ИПР из Excel файла...');

try {
    // Читаем Excel файл
    const workbook = XLSX.readFile('ИПР.xlsx');
    const sheetName = workbook.SheetNames[0]; // Берем первый лист
    const worksheet = workbook.Sheets[sheetName];
    
    // Конвертируем в JSON
    const data = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
    
    console.log(`Найдено ${data.length - 1} строк данных (исключая заголовок)`);
    
    // Пропускаем заголовок (первую строку)
    const rows = data.slice(1);
    
    let importedCount = 0;
    let skippedCount = 0;
    
    // Сначала полностью очищаем таблицу idp_templates
    console.log('Очищаем таблицу idp_templates...');
    db.prepare('DELETE FROM idp_templates').run();
    
    // Подготавливаем запрос для вставки
    const insertStmt = db.prepare(`
        INSERT INTO idp_templates (skill_id, level, recommendation_text)
        VALUES (?, ?, ?)
    `);
    
    // Обрабатываем каждую строку
    for (const row of rows) {
        if (row.length < 4) {
            console.log('Пропускаю строку с недостаточным количеством данных:', row);
            skippedCount++;
            continue;
        }
        
        const [skillId, skillName, level, recommendation] = row;
        
        // Проверяем, что все необходимые данные есть
        if (!skillId || !skillName || !level || !recommendation) {
            console.log('Пропускаю строку с пустыми данными:', row);
            skippedCount++;
            continue;
        }
        
        // Вставляем в базу данных
        try {
            insertStmt.run(skillId, level, recommendation);
            importedCount++;
            console.log(`Импортирован: ${skillName} - Уровень ${level}`);
        } catch (error) {
            console.error(`Ошибка при импорте ${skillName} - Уровень ${level}:`, error.message);
            skippedCount++;
        }
    }
    
    console.log(`\nИмпорт завершен:`);
    console.log(`- Успешно импортировано: ${importedCount}`);
    console.log(`- Пропущено: ${skippedCount}`);
    
} catch (error) {
    console.error('Ошибка при импорте:', error);
} finally {
    db.close();
}