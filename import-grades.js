const XLSX = require('xlsx');
const Database = require('better-sqlite3');
const path = require('path');

const db = new Database('assessment.db');

console.log('Импортирую грейды из Excel файла...');

try {
    // Читаем Excel файл
    const workbook = XLSX.readFile('Грейды.xlsx');
    const sheetName = 'Грейды'; // Используем конкретное имя листа
    const worksheet = workbook.Sheets[sheetName];
    
    if (!worksheet) {
        throw new Error(`Лист "Грейды" не найден в файле`);
    }
    
    // Конвертируем в JSON
    const data = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
    
    console.log(`Найдено ${data.length - 1} строк данных (исключая заголовок)`);
    
    // Пропускаем заголовок (первую строку)
    const rows = data.slice(1);
    
    let importedCount = 0;
    let skippedCount = 0;
    
    // Сначала полностью очищаем таблицу grades
    console.log('Очищаем таблицу grades...');
    db.prepare('DELETE FROM grades').run();
    
    // Подготавливаем запрос для вставки
    const insertStmt = db.prepare(`
        INSERT INTO grades (skill_id, grade, requirement)
        VALUES (?, ?, ?)
    `);
    
    // Используем оригинальные названия грейдов из Excel (без маппинга)
    const gradeMapping = {};
    
    // Получаем заголовки для определения грейдов
    const headers = data[0] || [];
    const rawGradeColumns = headers.filter(h => h && 
        h !== 'skill_id' && 
        h !== 'skill_id ' && // Убираем с пробелом в конце
        h !== 'Навык' && 
        h !== 'Категория' && 
        h !== 'Подкатегория' &&
        !h.toString().includes('skill_id')); // Дополнительная проверка
    
    // Используем оригинальные названия грейдов (без маппинга)
    const gradeColumns = rawGradeColumns;
    
    console.log('Оригинальные грейды:', rawGradeColumns);
    console.log('Маппированные грейды:', gradeColumns);
    
    // Обрабатываем каждую строку
    for (const row of rows) {
        if (row.length < 3) {
            console.log('Пропускаю строку с недостаточным количеством данных:', row);
            skippedCount++;
            continue;
        }
        
        const skillId = row[0]; // Первая колонка - skill_id
        const skillName = row[1]; // Вторая колонка - Навык
        
        // Проверяем, что все необходимые данные есть
        if (!skillId || !skillName) {
            console.log('Пропускаю строку с пустыми данными:', row);
            skippedCount++;
            continue;
        }
        
        // Обрабатываем каждый грейд для этого навыка
        for (let i = 0; i < rawGradeColumns.length; i++) {
            const originalGradeName = rawGradeColumns[i];
            const mappedGradeName = gradeMapping[originalGradeName] || originalGradeName;
            const requirement = row[i + 2]; // Смещение на 2 из-за skill_id и Навык
            
            if (requirement !== undefined && requirement !== null && requirement !== '') {
                try {
                    insertStmt.run(skillId, mappedGradeName, requirement);
                    importedCount++;
                    console.log(`Импортирован: ${skillName} - ${mappedGradeName}: ${requirement}`);
                } catch (error) {
                    console.error(`Ошибка при импорте ${skillName} - ${mappedGradeName}:`, error.message);
                    skippedCount++;
                }
            }
        }
    }
    
    console.log(`\nИмпорт завершен:`);
    console.log(`- Успешно импортировано: ${importedCount}`);
    console.log(`- Пропущено: ${skippedCount}`);
    
    // Пересчитываем грейды всех пользователей
    console.log('\n🔄 Пересчитываем грейды пользователей...');
    recalculateAllUserGrades();
    
} catch (error) {
    console.error('Ошибка при импорте:', error);
} finally {
    db.close();
}

// Функция пересчета грейдов всех пользователей
function recalculateAllUserGrades() {
    try {
        // Получаем всех пользователей
        const users = db.prepare('SELECT id, name, last_grade FROM users').all();
        console.log(`Найдено ${users.length} пользователей для пересчета грейдов`);
        
        // Получаем все навыки
        const questions = db.prepare('SELECT id, name FROM questions ORDER BY id').all();
        
        let updatedCount = 0;
        let unchangedCount = 0;
        
        for (const user of users) {
            // Получаем навыки пользователя
            const userSkills = db.prepare(`
                SELECT skill_id, grade 
                FROM skill_scores 
                WHERE user_id = ? 
                ORDER BY skill_id
            `).all(user.id);
            
            // Определяем правильный грейд
            const correctGrade = determineUserGrade(userSkills, questions);
            
            if (correctGrade !== user.last_grade) {
                // Обновляем грейд пользователя
                db.prepare('UPDATE users SET last_grade = ? WHERE id = ?').run(correctGrade, user.id);
                console.log(`  ✅ ${user.name}: ${user.last_grade || 'null'} → ${correctGrade}`);
                updatedCount++;
            } else {
                console.log(`  ⏸️  ${user.name}: ${correctGrade} (без изменений)`);
                unchangedCount++;
            }
        }
        
        console.log(`\n📊 Пересчет грейдов завершен:`);
        console.log(`- Обновлено: ${updatedCount}`);
        console.log(`- Без изменений: ${unchangedCount}`);
        
    } catch (error) {
        console.error('Ошибка при пересчете грейдов:', error);
    }
}

// Функция определения грейда пользователя на основе его навыков
function determineUserGrade(userSkills, questions) {
    // Получаем все уникальные грейды из базы данных
    const allGradesData = db.prepare('SELECT DISTINCT grade FROM grades ORDER BY grade').all();
    const allGrades = allGradesData.map(g => g.grade).filter(g => g && 
        g !== 'skill_id' && 
        g !== 'skill_id ' && 
        g !== 'Навык' && 
        g !== 'Категория' && 
        g !== 'Подкатегория' &&
        !g.toString().includes('skill_id'));
    
    // Ищем самый высокий грейд, который пользователь может достичь
    // Начинаем с самого высокого грейда и идем вниз
    for (let i = allGrades.length - 1; i >= 0; i--) {
        const grade = allGrades[i];
        
        // Получаем все требования для этого грейда
        const gradeRequirements = db.prepare('SELECT skill_id, requirement FROM grades WHERE grade = ?').all(grade);
        
        if (gradeRequirements.length === 0) {
            continue; // Пропускаем грейды без требований
        }
        
        // Проверяем, может ли пользователь достичь этот грейд
        let canAchieve = true;
        
        for (const req of gradeRequirements) {
            const userSkill = userSkills.find(s => s.skill_id === req.skill_id);
            const userGrade = userSkill ? userSkill.grade : 0;
            
            if (userGrade < req.requirement) {
                canAchieve = false;
                break;
            }
        }
        
        // Если пользователь может достичь этот грейд, возвращаем его
        if (canAchieve) {
            return grade;
        }
    }
    
    // Если не может достичь ни одного грейда, возвращаем самый низкий грейд
    // Сортируем грейды в правильном порядке (от низкого к высокому)
    const sortedGrades = allGrades.sort((a, b) => {
        const order = ['Junior+', 'Middle', 'Middle+', 'Senior', 'Senior+', 'Expert', 'Expert+', 'Head'];
        const indexA = order.indexOf(a);
        const indexB = order.indexOf(b);
        
        if (indexA === -1 && indexB === -1) return 0;
        if (indexA === -1) return 1;
        if (indexB === -1) return -1;
        
        return indexA - indexB;
    });
    
    return sortedGrades[0] || 'Junior+';
}

