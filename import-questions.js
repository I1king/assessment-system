const XLSX = require('xlsx');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const db = new Database('assessment.db');

console.log('Импортирую вопросы из Excel файла...');

// Проверяем, существует ли файл
if (!fs.existsSync('Вопросы.xlsx')) {
    console.error('Файл Вопросы.xlsx не найден!');
    process.exit(1);
}

console.log('Файл Вопросы.xlsx найден, начинаем импорт...');

try {
    // Читаем Excel файл
    const workbook = XLSX.readFile('Вопросы.xlsx');
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    
    // Конвертируем в JSON
    const data = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
    
    console.log(`Найдено ${data.length - 1} строк данных (исключая заголовок)`);
    
    // Пропускаем заголовок (первую строку)
    const rows = data.slice(1);
    
    let importedCount = 0;
    let skippedCount = 0;
    
    // Сначала полностью очищаем таблицу questions
    console.log('Очищаем таблицу questions...');
    db.prepare('DELETE FROM questions').run();
    
    // Загружаем категории из файла грейдов
    console.log('Загружаем категории из файла грейдов...');
    const gradesWorkbook = XLSX.readFile('Грейды.xlsx');
    const gradesSheet = gradesWorkbook.Sheets['Грейды'];
    const gradesData = XLSX.utils.sheet_to_json(gradesSheet);
    
    const skillCategories = {};
    const skillSubCategories = {};
    gradesData.forEach(row => {
        const skillId = row['skill_id '] || row['skill_id'];
        const category = row['Категория'];
        const subCategory = row['Подкатегория'];
        if (skillId && category) {
            skillCategories[skillId] = category;
        }
        if (skillId && subCategory) {
            skillSubCategories[skillId] = subCategory;
        }
    });
    
    console.log(`Загружено ${Object.keys(skillCategories).length} категорий навыков`);
    console.log(`Загружено ${Object.keys(skillSubCategories).length} подкатегорий навыков`);
    
    // Добавляем колонку subcategory если её нет
    try {
        db.prepare('ALTER TABLE questions ADD COLUMN subcategory TEXT').run();
        console.log('Колонка subcategory добавлена в таблицу questions');
    } catch (error) {
        // Колонка уже существует
        console.log('Колонка subcategory уже существует');
    }
    
    // Подготавливаем запрос для вставки
    const insertStmt = db.prepare(`
        INSERT OR REPLACE INTO questions (id, name, category, subcategory, questions)
        VALUES (?, ?, ?, ?, ?)
    `);
    
    // Обрабатываем каждую строку как в оригинальной функции loadQuestions
    const skillsMap = new Map();
    
    for (const row of rows) {
        // Проверяем, что строка не пустая и содержит основные данные
        if (!row || row.length === 0 || !row[0] || !row[1]) {
            continue; // Пропускаем пустые строки без вывода
        }
        
        const [skillId, skillName, level, questionText] = row;
        
        // Проверяем, что основные данные есть (skillId и skillName обязательны)
        if (!skillId || !skillName) {
            continue; // Пропускаем без вывода
        }
        
        // Если нет level или questionText, пропускаем эту строку
        if (level === undefined || !questionText) {
            continue;
        }
        
        if (!skillsMap.has(skillId)) {
            skillsMap.set(skillId, { id: skillId, name: skillName, questions: [] });
        }
        skillsMap.get(skillId).questions.push({ level: level, text: questionText });
    }
    
    // Сохраняем сгруппированные данные в базу
    for (const [skillId, skill] of skillsMap) {
        // Сортируем вопросы по уровню
        skill.questions.sort((a, b) => a.level - b.level);
        const questionsJson = JSON.stringify(skill.questions.map(q => q.text));
        
        // Получаем категорию и подкатегорию для навыка
        const category = skillCategories[skillId] || '';
        const subcategory = skillSubCategories[skillId] || '';
        
        try {
            insertStmt.run(skillId, skill.name, category, subcategory, questionsJson);
            importedCount++;
            console.log(`Импортирован: ${skill.name} (${skill.questions.length} вопросов, категория: ${category}, подкатегория: ${subcategory})`);
        } catch (error) {
            console.error(`Ошибка при импорте ${skill.name}:`, error.message);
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

