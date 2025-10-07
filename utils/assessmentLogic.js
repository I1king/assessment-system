function getSkillGrade(skillId, answers) {
    for (let level = 4; level >= 1; level--) {
        const answer = answers[`q_${skillId}_${level}`];
        if (answer === 'yes') {
            return level;
        }
    }
    return 0;
}

function determineOverallGrade(skillGradesByName, gradeData, questionsData) {
    const gradeOrder = gradeData.gradeOrder || []; 
    if (gradeOrder.length === 0) {
        return 'Не определён';
    }
    
    // Проверяем, есть ли у пользователя хотя бы один навык с оценкой больше 0
    const hasAnySkills = Object.values(skillGradesByName).some(grade => grade > 0);
    if (!hasAnySkills) {
        return 'Не определён';
    }
    
    const reversedGradeOrder = [...gradeOrder].reverse();
    
    for (const gradeName of reversedGradeOrder) {
        const requirements = gradeData.grades[gradeName];

        // --- ДОБАВЛЕНА ПРОВЕРКА ---
        // Если для грейда в Excel не указано НИ ОДНОГО требования,
        // то мы не можем его присвоить и переходим к следующему.
        if (!requirements || Object.keys(requirements).length === 0) {
            continue;
        }

        let meetsAllRequirements = true;
        for (const [skillId, requiredGrade] of Object.entries(requirements)) {
            const skillInfo = questionsData.find(s => s.id == skillId);
            if (!skillInfo) continue;
            
            const userGrade = skillGradesByName[skillInfo.name] || 0;
            
            if (userGrade < requiredGrade) {
                meetsAllRequirements = false;
                break; 
            }
        }

        if (meetsAllRequirements) {
            return gradeName;
        }
    }

    return gradeOrder[0]; 
}

module.exports = {
    getSkillGrade,
    determineOverallGrade
};
