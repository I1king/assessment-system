// Переменные
let currentUserData = null;
let spiderChartInstance = null;
let chartCategories = [];
let currentChartIndex = 0;
let questionsData = [];
let currentIdpCheckbox = null;
let idpTaskCreated = false; // Флаг для отслеживания создания задачи ИПР
let lastCheckboxStates = {}; // Сохраняем последнее состояние чекбоксов // Отслеживаем текущий чекбокс ИПР

// Функция проверки авторизации
async function checkAuth() {
    try {
        const response = await fetch('/api/admin/check-auth');
        if (!response.ok) {
            // Если не авторизован, перенаправляем на страницу входа
            window.location.href = '/admin-login.html';
            return false;
        }
        return true;
    } catch (error) {
        console.error('Ошибка проверки авторизации:', error);
        window.location.href = '/admin-login.html';
        return false;
    }
}


// DOM элементы
let userListElement, userDetailsElement, noUserSelectedElement, allDesignersView;
let stickyHeader, saveButton, addUserBtn, deleteUserBtn, allDesignersBtn, exportBtn;
let saveBar, chartCarouselWidget, spiderChart, chartTitle, chartPrevBtn, chartNextBtn;

document.addEventListener('DOMContentLoaded', async function() {
    console.log('DOM загружен, инициализируем...');
    
    // Проверяем авторизацию
    const isAuthenticated = await checkAuth();
    if (!isAuthenticated) {
        return; // Если не авторизован, останавливаем инициализацию
    }
    
    // Инициализируем элементы
    userListElement = document.getElementById('userList');
    userDetailsElement = document.getElementById('userDetails');
    noUserSelectedElement = document.getElementById('noUserSelected');
    allDesignersView = document.getElementById('allDesignersView');
    stickyHeader = document.getElementById('sticky-progress-header');
    saveButton = document.getElementById('saveSkillsBtn');
    addUserBtn = document.getElementById('addUserBtn');
    deleteUserBtn = document.getElementById('deleteUserBtn');
    allDesignersBtn = document.getElementById('allDesignersBtn');
    exportBtn = document.getElementById('exportXlsxBtn');
    saveBar = document.getElementById('sticky-save-bar');
    chartCarouselWidget = document.getElementById('chart-carousel-widget');
    spiderChart = document.getElementById('spiderChart');
    chartTitle = document.getElementById('chart-title');
    chartPrevBtn = document.getElementById('chart-prev-btn');
    chartNextBtn = document.getElementById('chart-next-btn');
    
    console.log('Элементы найдены:', {
        userList: !!userListElement,
        userDetails: !!userDetailsElement,
        noUserSelected: !!noUserSelectedElement,
        allDesigners: !!allDesignersView
    });
    
    // Загружаем данные
    await loadQuestionsData();
    loadUsers();
    setupStickyHeaderObserver();
    setupModal();
    
    // Скрываем sticky-панель при инициализации
    if (stickyHeader) stickyHeader.classList.add('hidden');
    // Показываем страницу выбора пользователя при инициализации
    if (noUserSelectedElement) noUserSelectedElement.classList.remove('hidden');
    if (userDetailsElement) userDetailsElement.classList.add('hidden');
    
    // Обработчики событий
    if (addUserBtn) addUserBtn.addEventListener('click', showAddUserModal);
    if (deleteUserBtn) deleteUserBtn.addEventListener('click', deleteUser);
    if (userListElement) userListElement.addEventListener('click', handleUserListClick);
    if (allDesignersBtn) allDesignersBtn.addEventListener('click', showAllDesigners);
    if (exportBtn) exportBtn.addEventListener('click', exportToXlsx);
    if (saveButton) saveButton.addEventListener('click', saveSkills);
    if (chartPrevBtn) chartPrevBtn.addEventListener('click', () => switchChart(-1));
    if (chartNextBtn) chartNextBtn.addEventListener('click', () => switchChart(1));
    
    // Обработчик клика по пользователю в списке (возврат к деталям)
    document.addEventListener('click', (e) => {
        if (e.target.closest('.user-item')) {
            // Не показываем sticky bar при клике на кнопку копирования ссылки
            if (e.target.classList.contains('copy-link-btn')) {
                return;
            }
            console.log('Возвращаемся к деталям пользователя');
            if (allDesignersView) allDesignersView.classList.add('hidden');
            if (userDetailsElement) userDetailsElement.classList.remove('hidden');
            if (stickyHeader) {
                console.log('Инициализируем sticky header (скрыт по умолчанию)');
                stickyHeader.classList.add('hidden');
                stickyHeader.classList.remove('visible');
                stickyHeader.style.display = 'none';
            }
        }
    });
});

async function loadQuestionsData() {
    try {
        const response = await fetch('/api/questions');
        const data = await response.json();
        questionsData = data.skills || data;
        console.log('Вопросы загружены:', questionsData.length);
    } catch (error) {
        console.error('Ошибка загрузки вопросов:', error);
    }
}

async function loadUsers() {
    try {
        console.log('Загружаем пользователей...');
        const response = await fetch('/api/users');
        if (!response.ok) throw new Error('Ошибка сети');
        const usersList = await response.json();
        console.log('Пользователи получены:', usersList);
        renderUserList(usersList);
    } catch (error) {
        console.error('Ошибка загрузки пользователей:', error);
        if (userListElement) {
            userListElement.innerHTML = '<li class="error">Ошибка загрузки пользователей</li>';
        }
    }
}

function renderUserList(usersList) {
    console.log('Рендерим список пользователей:', usersList);
    if (!userListElement) {
        console.error('userListElement не найден!');
        return;
    }
    userListElement.innerHTML = '';
    usersList.forEach(user => {
        const li = document.createElement('li');
        li.className = 'user-item';
        li.dataset.userId = user.ID;
        
        const userNameSpan = document.createElement('span');
        userNameSpan.className = 'user-name';
        userNameSpan.textContent = user.Имя;

        const copyBtn = document.createElement('button');
        copyBtn.className = 'copy-link-btn';
        copyBtn.title = 'Скопировать ссылку для опросника';
        copyBtn.innerHTML = '🔗';

        li.appendChild(userNameSpan);
        li.appendChild(copyBtn);
        userListElement.appendChild(li);
    });
}

function handleUserListClick(event) {
    const target = event.target;
    const userItem = target.closest('.user-item');
    
    if (!userItem) return;
    
    const userId = userItem.dataset.userId;
    
    if (target.classList.contains('copy-link-btn')) {
        // Получаем UUID пользователя для публичной ссылки
        fetch('/api/users')
            .then(response => response.json())
            .then(users => {
                const user = users.find(u => u.ID == userId);
                if (user && user.UUID) {
                    const url = window.location.origin + '/index.html?userUuid=' + user.UUID;
                    navigator.clipboard.writeText(url).then(() => {
                        showSuccess('Публичная ссылка для пользователя скопирована!');
                    }).catch(err => {
                        showError('Не удалось скопировать ссылку.');
                    });
                } else {
                    showError('UUID пользователя не найден');
                }
            })
            .catch(err => {
                showError('Ошибка получения данных пользователя');
            });
    } else {
        selectUser(userId);
    }
}

async function selectUser(userId) {
    document.querySelectorAll('.user-item').forEach(item => {
        item.classList.toggle('selected', item.dataset.userId == userId);
    });
    
    // Сначала скрываем все элементы
    if (userDetailsElement) userDetailsElement.classList.add('hidden');
    if (noUserSelectedElement) noUserSelectedElement.classList.add('hidden');
    if (allDesignersView) allDesignersView.classList.add('hidden');
    if (stickyHeader) {
        stickyHeader.classList.remove('visible');
        stickyHeader.classList.add('hidden');
    }
    
    try {
        const response = await fetch('/api/admin/user/' + userId + '?t=' + new Date().getTime());
        if (!response.ok) throw new Error('Пользователь не найден');
        const userData = await response.json();
        await displayUserData(userData);
        // Показываем детали пользователя только после успешной загрузки
        if (userDetailsElement) userDetailsElement.classList.remove('hidden');
        if (stickyHeader) stickyHeader.classList.remove('hidden');
    } catch (error) {
        showError('Не удалось загрузить данные пользователя');
        // Показываем сообщение об ошибке только в случае ошибки
        if (noUserSelectedElement) noUserSelectedElement.classList.remove('hidden');
        // Скрываем sticky-панель на странице выбора пользователя
        if (stickyHeader) stickyHeader.classList.add('hidden');
    }
}

function showAddUserModal() {
    const content = '<h2>Добавить нового пользователя</h2>' +
        '<input type="text" id="new-user-name" class="modal-input" placeholder="Введите имя">' +
        '<button class="modal-save-btn" onclick="addNewUser()">Сохранить</button>';
    openModal(content);
    document.getElementById('new-user-name').focus();
}

async function addNewUser() {
    const nameInput = document.getElementById('new-user-name');
    const name = nameInput.value.trim();
    if (!name) return showError('Имя не может быть пустым.');

    try {
        const response = await fetch('/api/users/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Ошибка сервера');
        
        showSuccess('Пользователь "' + name + '" добавлен.');
        closeModal();
        await loadUsers();
    } catch (error) {
        showError('Ошибка добавления: ' + error.message);
    }
}

async function deleteUser() {
    if (!currentUserData) return;
    const userId = currentUserData.user.ID;
    const userName = currentUserData.user.Имя;
    if (!confirm('Вы уверены, что хотите удалить пользователя "' + userName + '"? Это действие необратимо.')) return;

    try {
        const response = await fetch('/api/users/' + userId, { method: 'DELETE' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Ошибка сервера');

        showSuccess('Пользователь "' + userName + '" удален.');
        currentUserData = null;
        if (userDetailsElement) userDetailsElement.classList.add('hidden');
        if (noUserSelectedElement) noUserSelectedElement.classList.remove('hidden');
        // Скрываем sticky-панель на странице выбора пользователя
        if (stickyHeader) stickyHeader.classList.add('hidden');
        await loadUsers();

    } catch (error) {
        showError('Ошибка удаления: ' + error.message);
    }
}

async function displayUserData(data) {
    currentUserData = data;
    const userNameElement = document.getElementById('user-name-header');
    if (userNameElement) userNameElement.textContent = data.user.Имя;
    
    renderProgressWidget(data);
    updateStickyHeader(data);
    
    // Сначала загружаем задачи ИПР, чтобы правильно отобразить чекбоксы
    try {
        const response = await fetch('/api/user-dashboard/' + data.user.ID);
        const userData = await response.json();
        data.idpTasks = userData.idpTasks || [];
    } catch (error) {
        console.error('Ошибка загрузки задач ИПР:', error);
        data.idpTasks = [];
    }
    
    renderSkillsTable(data);
    renderChart(data);
    renderIdpTasks(data);
    const skillsWidget = document.getElementById('skills-table-widget');
    if (skillsWidget) {
        skillsWidget.oninput = (event) => {
            if (event.target.classList.contains('table-input')) {
                if (saveBar) saveBar.classList.add('visible');
            }
        };
    }
    if (saveBar) saveBar.classList.remove('visible');
}

function renderProgressWidget(data) {
    const progressWidget = document.getElementById('grade-progress-widget');
    if (!progressWidget) return;
    
    const skillsToImproveCount = data.growthAreas.length;
    const skillWord = getNounPluralForm(skillsToImproveCount, 'навык', 'навыка', 'навыков');
    let progressHTML = '';
    
    if (data.nextGrade) {
        progressHTML = '<div class="grade-track"><div class="grade-names">' + data.currentGrade + ' <span>&rarr;</span> ' + data.nextGrade + '</div> <span class="progress-percent">' + data.progress + '%</span></div><div class="progress-bar-container"><div class="progress-bar-fill" style="width: ' + data.progress + '%"></div></div><div class="progress-text">Нужно улучшить ' + skillsToImproveCount + ' ' + skillWord + '</div>';
    } else {
        progressHTML = '<div class="grade-track">' + data.currentGrade + '</div><p style="margin-top: 15px;">Это максимальный грейд!</p>';
    }
    
    const feedbackHTML = '<div class="feedback-section"><h4>Что мешает?</h4><p>' + (data.user.hindranceText || '<em>...</em>') + '</p></div><div class="feedback-section"><h4>Как бы хотел?</h4><p>' + (data.user.growthPlanText || '<em>...</em>') + '</p></div>';
    progressWidget.innerHTML = '<div class="sticky-content">' + progressHTML + '</div><div class="collapsible-content">' + feedbackHTML + '</div>';
}

function renderSkillsTable(data) {
    const skillsWidget = document.getElementById('skills-table-widget');
    if (!skillsWidget) return;
    
    // Проверяем, что data.skills существует
    if (!data.skills || typeof data.skills !== 'object') {
        console.error('data.skills is not available:', data.skills);
        return;
    }
    
    const growthSkillNames = data.growthAreas ? data.growthAreas.map(area => area.skill) : [];
    const otherSkillNames = Object.keys(data.skills).filter(skill => !growthSkillNames.includes(skill) && data.skills[skill] > 0);
    
    const renderTableRows = (skillNames) => {
        let rowsHTML = '';
        skillNames.forEach(skillName => {
            const grade = Number(data.skills[skillName]) || 0;
            let categoryText = data.skillToMainCategoryMap[skillName] || 'Другое';
            categoryText = String(categoryText).split(' / ')[0];
            const categoryClass = sanitizeClassName(categoryText);
            
            // Проверяем, есть ли ИПР задачи для этого навыка
            const hasIdpTasks = data.idpTasks && data.idpTasks.some(task => task.skill_name === skillName);
            
            rowsHTML += '<tr>' +
                '<td>' + skillName + '</td>' +
                '<td><span class="category-tag tag-' + categoryClass + '">' + categoryText + '</span></td>' +
                '<td><input class="table-input" type="number" min="0" max="4" value="' + grade + '" data-skill-name="' + skillName + '"></td>' +
                '<td><button class="view-btn" onclick="showQuestionsForSkill(\'' + skillName.replace(/'/g, "\\'") + '\')">Посмотреть</button></td>' +
                '<td><div class="idp-checkbox-wrapper"><input type="checkbox" data-skill="' + skillName + '" ' + (hasIdpTasks ? 'checked' : '') + ' onchange="if(this.checked) showIdpForSkill(this, \'' + skillName.replace(/'/g, "\\'") + '\'); else hideIdpForSkill(this, \'' + skillName.replace(/'/g, "\\'") + '\')"></div></td>' +
            '</tr>';
        });
        return rowsHTML;
    };

    let tableHTML = '<h3>Навыки</h3><table id="skills-table" class="skills-table">' +
        '<thead><tr><th>Навык</th><th>Категория</th><th>Оценка</th><th>Вопросы</th><th>ИПР</th></tr></thead>' +
        '<tbody>';
    if (growthSkillNames.length > 0) {
        tableHTML += '<tr><td colspan="5" class="group-header">Точки роста</td></tr>';
        tableHTML += renderTableRows(growthSkillNames);
    }
    if (otherSkillNames.length > 0) {
        tableHTML += '<tr><td colspan="5" class="group-header">Остальные навыки</td></tr>';
        tableHTML += renderTableRows(otherSkillNames);
    }
    tableHTML += '</tbody></table>';
    skillsWidget.innerHTML = tableHTML;
}

async function renderIdpTasks(data, savedCheckboxStates = null) {
    const idpWidget = document.getElementById('idp-tasks-widget');
    if (!idpWidget) return;
    
    const userId = data.user.ID;
    
    // Используем переданное состояние чекбоксов или сохраняем текущее
    let checkboxStates = savedCheckboxStates;
    if (!checkboxStates) {
        checkboxStates = {};
        const checkboxes = document.querySelectorAll('input[data-skill]');
        checkboxes.forEach(checkbox => {
            const skillName = checkbox.getAttribute('data-skill');
            checkboxStates[skillName] = checkbox.checked;
        });
    }
    
    try {
        // Используем переданные данные, если они есть, иначе загружаем
        let userData = data;
        if (!data.idpTasks) {
            const response = await fetch('/api/user-dashboard/' + userId);
            userData = await response.json();
        }
        
        console.log('renderIdpTasks вызвана с данными:', userData);
        
        if (userData.idpTasks && userData.idpTasks.length > 0) {
            console.log('Отображаем задачи ИПР:', userData.idpTasks.length);
            const tasksHTML = userData.idpTasks.map(task => {
                const statusText = getStatusText(task.status, task.completion_comment);
                let statusClass;
                
                // Определяем класс статуса на основе текста статуса
                if (statusText === 'Завершено') {
                    statusClass = 'status-completed';
                } else if (statusText === 'В работе') {
                    statusClass = 'status-in-progress';
                } else if (statusText === 'Не завершена') {
                    statusClass = 'status-not-completed';
                } else {
                    statusClass = 'status-' + task.status.replace('_', '-');
                }
                
                return '<div class="idp-task-item">' +
                    '<div class="idp-task-header">' +
                        '<span class="idp-task-title">' + (task.task_title || 'Задача ИПР') + '</span>' +
                        '<div class="idp-task-actions">' +
                            '<span class="idp-task-status ' + statusClass + '">' + statusText + '</span>' +
                            '<button class="idp-delete-btn" onclick="deleteIdpTask(' + task.id + ')" title="Удалить задачу">×</button>' +
                        '</div>' +
                    '</div>' +
                    '<div class="idp-task-skill">' + (task.skill_name || 'Неизвестный навык') + ' - Уровень ' + task.target_level + '</div>' +
                    '<div class="idp-task-description">' + (task.task_description || '') + '</div>' +
                    (task.completion_comment ? 
                        '<div class="idp-task-comment">' +
                            '<strong>Комментарий:</strong> ' + task.completion_comment.substring(0, 100) + (task.completion_comment.length > 100 ? '...' : '') +
                        '</div>' : '') +
                '</div>';
            }).join('');
            
            idpWidget.innerHTML = '<h3>Задачи ИПР</h3><div class="idp-tasks-list">' + tasksHTML + '</div>';
            console.log('HTML обновлен для задач ИПР');
            
            // Восстанавливаем состояние чекбоксов на основе наличия задач ИПР
            const allCheckboxes = document.querySelectorAll('input[data-skill]');
            allCheckboxes.forEach(checkbox => {
                const skillName = checkbox.getAttribute('data-skill');
                
                // Проверяем, есть ли задачи ИПР для этого навыка
                const hasIdpTasks = userData.idpTasks.some(task => 
                    task.skill_name === skillName
                );
                
                // Отмечаем чекбокс, если есть задачи ИПР, или используем сохраненное состояние
                if (hasIdpTasks) {
                    checkbox.checked = true;
                    console.log('Чекбокс отмечен для навыка (есть задачи ИПР):', skillName);
                } else if (checkboxStates && checkboxStates.hasOwnProperty(skillName)) {
                    checkbox.checked = checkboxStates[skillName];
                    console.log('Чекбокс восстановлен из сохраненного состояния для навыка:', skillName, 'состояние:', checkboxStates[skillName]);
                } else {
                    checkbox.checked = false;
                    console.log('Чекбокс сброшен для навыка:', skillName);
                }
            });
        } else {
            idpWidget.innerHTML = '<h3>Задачи ИПР</h3><p>У пользователя пока нет задач ИПР. Создайте задачи, поставив галочку в таблице навыков выше.</p>';
            
            // Сбрасываем все чекбоксы, если нет задач ИПР
            const allCheckboxes = document.querySelectorAll('input[data-skill]');
            allCheckboxes.forEach(checkbox => {
                checkbox.checked = false;
            });
            console.log('Все чекбоксы сброшены - нет задач ИПР');
        }
    } catch (error) {
        console.error('Ошибка загрузки задач ИПР:', error);
        idpWidget.innerHTML = '<h3>Задачи ИПР</h3><p>Ошибка загрузки задач ИПР</p>';
    }
}

function getStatusText(status, completionComment) {
    // Если задача завершена, всегда показываем "Завершено"
    if (status === 'completed') {
        return 'Завершено';
    }
    
    // Если есть комментарий и задача не завершена - показываем "В работе"
    if (completionComment && completionComment.trim() !== '') {
        return 'В работе';
    }
    
    // Если задача в ожидании или в процессе без комментария
    if (status === 'pending' || status === 'in_progress') {
        return 'Не завершена';
    }
    
    // Для других статусов возвращаем как есть
    return status || 'Неизвестно';
}

function copyUserDashboardLink() {
    console.log('=== copyUserDashboardLink НАЧАЛО ===');
    console.log('currentUserData:', currentUserData);
    
    if (!currentUserData || !currentUserData.user) {
        console.error('currentUserData или currentUserData.user не найдены');
        showError('Пользователь не выбран');
        return;
    }

    // Поддерживаем разные структуры данных
    const userId = currentUserData.user.ID || currentUserData.user.id;
    console.log('userId:', userId);
    
    if (!userId) {
        console.error('userId не найден в currentUserData.user:', currentUserData.user);
        showError('ID пользователя не найден');
        return;
    }

    const baseUrl = window.location.origin;
    
    // Получаем UUID пользователя для публичной ссылки
    fetch('/api/users')
        .then(response => response.json())
        .then(users => {
            console.log('Получены пользователи:', users);
            const user = users.find(u => u.ID == userId);
            console.log('Найденный пользователь:', user);
            
            if (user && user.UUID) {
                const dashboardUrl = baseUrl + '/user-dashboard.html?userUuid=' + user.UUID;
                console.log('Создана ссылка:', dashboardUrl);
                
                // Копируем ссылку в буфер обмена
                navigator.clipboard.writeText(dashboardUrl).then(() => {
                    showSuccess('Публичная ссылка на дашборд скопирована!');
                }).catch(() => {
                    // Fallback для старых браузеров
                    const textArea = document.createElement('textarea');
                    textArea.value = dashboardUrl;
                    document.body.appendChild(textArea);
                    textArea.select();
                    document.execCommand('copy');
                    document.body.removeChild(textArea);
                    showSuccess('Публичная ссылка на дашборд скопирована!');
                });
            } else {
                console.error('UUID не найден для пользователя:', user);
                showError('UUID пользователя не найден');
            }
        })
        .catch(err => {
            console.error('Ошибка получения пользователей:', err);
            showError('Ошибка получения данных пользователя');
        });
}

async function deleteIdpTask(taskId) {
    if (!confirm('Вы уверены, что хотите удалить эту задачу ИПР?')) {
        return;
    }

    try {
        const response = await fetch('/api/idp-task/' + taskId, {
            method: 'DELETE'
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Ошибка сервера');

        showSuccess('Задача ИПР удалена!');
        
        // Загружаем свежие данные пользователя с задачами ИПР
        const userId = currentUserData?.user?.ID;
        if (!userId) {
            console.error('Ошибка: userId не найден');
            return;
        }
        const userResponse = await fetch('/api/user-dashboard/' + userId);
        const userData = await userResponse.json();
        
        // Обновляем всю структуру currentUserData
        currentUserData = {
            ...userData,
            skills: userData.skillScores || {},
            user: userData.user,
            idpTasks: userData.idpTasks || []
        };
        
        // Обновляем таблицу навыков с правильными чекбоксами
        renderSkillsTable(currentUserData);
        
        // Обновляем отображение задач ИПР
        await renderIdpTasks(currentUserData);
    } catch (error) {
        showError('Ошибка удаления: ' + error.message);
    }
}

async function showIdpForSkill(checkbox, skillName) {
    // Проверяем, что currentUserData.skills существует
    if (!currentUserData.skills || typeof currentUserData.skills !== 'object') {
        console.error('currentUserData.skills is not available:', currentUserData.skills);
        openModal('<h2>Ошибка</h2><p>Данные о навыках недоступны. Попробуйте обновить страницу.</p>');
        checkbox.checked = false;
        return;
    }
    
    // Получаем userId с поддержкой разных структур данных
    const userId = currentUserData.user.ID || currentUserData.user.id;
    if (!userId) {
        console.error('currentUserData.user.ID/id is not available:', currentUserData.user);
        openModal('<h2>Ошибка</h2><p>ID пользователя недоступен. Попробуйте обновить страницу.</p>');
        checkbox.checked = false;
        return;
    }
    
    const currentGrade = currentUserData.skills[skillName];
    
    // Сбрасываем флаг создания задачи ИПР
    idpTaskCreated = false;
    
    // Сохраняем ссылку на текущий чекбокс
    currentIdpCheckbox = checkbox;

    if (currentGrade === undefined) {
        openModal('<h2>Ошибка</h2><p>Не удалось найти текущую оценку.</p>');
        checkbox.checked = false;
        currentIdpCheckbox = null;
        return;
    }
    if (currentGrade >= 4) {
        openModal('<h2>ИПР для навыка: ' + skillName + '</h2><p>По этому навыку уже достигнут максимальный уровень.</p>');
        setTimeout(() => { 
            checkbox.checked = false; 
            currentIdpCheckbox = null;
        }, 50); 
        return;
    }

    try {
        openModal('<h2>Загрузка...</h2>');
        const response = await fetch('/api/idp/' + encodeURIComponent(skillName) + '/' + currentGrade + '/' + userId);
        const data = await response.json();

        if (response.ok) {
            const targetLevel = currentGrade + 1;
            const content = '<h2>ИПР для навыка: ' + skillName + '</h2>' +
                '<p><strong>Рекомендации для достижения уровня ' + targetLevel + ':</strong></p>' +
                '<p><em>Вы можете отредактировать текст ниже перед созданием задач ИПР</em></p>' +
                '<textarea id="idp-textarea" class="modal-textarea" rows="12" style="width: 100%; padding: 15px; border: 1px solid #ddd; border-radius: 8px; font-family: inherit; font-size: 14px; line-height: 1.5; resize: vertical;">' + (data.recommendation || '') + '</textarea>' +
                '<div style="margin-top: 15px;">' +
                    '<button class="modal-save-btn" onclick="createIdpTasksFromText(\'' + skillName.replace(/'/g, "\\'") + '\', ' + targetLevel + ', ' + userId + ')" style="background: #10b981;">Создать задачу ИПР</button>' +
                '</div>';
            openModal(content);
        } else {
            throw new Error(data.error || 'Не удалось загрузить рекомендации.');
        }
    } catch (error) {
        openModal('<h2>Ошибка</h2><p>' + error.message + '</p>');
        checkbox.checked = false;
    }
}

async function hideIdpForSkill(checkbox, skillName) {
    if (checkbox.checked) return; // Если чекбокс установлен, ничего не делаем
    
    // Проверяем, что currentUserData.skills существует
    if (!currentUserData.skills || typeof currentUserData.skills !== 'object') {
        console.error('currentUserData.skills is not available:', currentUserData.skills);
        return;
    }
    
    // Получаем userId с поддержкой разных структур данных
    const userId = currentUserData.user.ID || currentUserData.user.id;
    if (!userId) {
        console.error('currentUserData.user.ID/id is not available:', currentUserData.user);
        return;
    }
    
    const currentGrade = currentUserData.skills[skillName];
    const targetLevel = currentGrade + 1;
    
    // Находим skillId по имени навыка
    const skillData = questionsData.find(s => s.name === skillName);
    if (!skillData) return;

    try {
        // Сначала пытаемся удалить задачи по конкретному уровню
        let response = await fetch('/api/idp-tasks-by-skill', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, skillId: skillData.id, targetLevel })
        });

        // Если не найдены задачи по конкретному уровню, удаляем все задачи по навыку
        if (!response.ok && response.status === 404) {
            console.log('Задачи по уровню не найдены, удаляем все задачи по навыку');
            response = await fetch('/api/idp-tasks-by-skill-all', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId, skillId: skillData.id })
            });
        }

        if (response.ok) {
            showSuccess('Задача ИПР удалена!');
            
            // Загружаем свежие данные пользователя с задачами ИПР
            const userResponse = await fetch('/api/user-dashboard/' + userId);
            const userData = await userResponse.json();
            
            // Обновляем всю структуру currentUserData
            currentUserData = {
                ...userData,
                skills: userData.skillScores || {},
                user: userData.user,
                idpTasks: userData.idpTasks || []
            };
            
            // Обновляем таблицу навыков с правильными чекбоксами
            renderSkillsTable(currentUserData);
            
            // Обновляем отображение задач ИПР
            await renderIdpTasks(currentUserData);
        } else {
            // Если и fallback не сработал, показываем ошибку
            const errorData = await response.json();
            console.error('Ошибка удаления ИПР задач:', response.status, errorData);
            showError('Ошибка удаления ИПР задач: ' + (errorData.error || 'Неизвестная ошибка'));
        }
    } catch (error) {
        console.error('Ошибка удаления задач ИПР:', error);
        showError('Ошибка удаления задач ИПР: ' + error.message);
    }
}

async function createIdpTasksFromText(skillName, targetLevel, userId) {
    console.log('=== createIdpTasksFromText НАЧАЛО ===');
    console.log('skillName:', skillName);
    console.log('targetLevel:', targetLevel);
    console.log('userId:', userId);
    
    try {
        const textarea = document.getElementById('idp-textarea');
        console.log('textarea найден:', !!textarea);
        const editedText = textarea.value.trim();
        console.log('editedText длина:', editedText.length);
        
        if (!editedText) {
            alert('Пожалуйста, введите текст ИПР');
            return;
        }

        // Найти skillId по skillName
        const skillData = questionsData.find(s => s.name === skillName);
        if (!skillData) {
            throw new Error('Навык не найден');
        }

        const response = await fetch('/api/create-idp-tasks-from-text', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                userId: userId,
                skillId: skillData.id,
                targetLevel: targetLevel,
                text: editedText
            })
        });

        const result = await response.json();
        console.log('Ответ сервера:', result);
        console.log('response.ok:', response.ok);
        
        if (response.ok) {
            console.log('=== УСПЕШНОЕ СОЗДАНИЕ ЗАДАЧ ===');
            showSuccess('Задачи ИПР успешно созданы из отредактированного текста!');
            idpTaskCreated = true; // Устанавливаем флаг успешного создания
            console.log('Флаг idpTaskCreated установлен в true');
            closeModal();
            
            // Отмечаем чекбокс ИПР для навыка
            const escapedSkillName = skillName.replace(/[!"#$%&'()*+,.\/:;<=>?@[\\\]^`{|}~]/g, '\\$&');
            const checkbox = document.querySelector('input[data-skill="' + escapedSkillName + '"]');
            if (checkbox) {
                checkbox.checked = true;
                console.log('Чекбокс отмечен для навыка:', skillName);
                
                // Сохраняем обновленное состояние чекбоксов после отметки
                lastCheckboxStates = {};
                const allCheckboxes = document.querySelectorAll('input[data-skill]');
                allCheckboxes.forEach(cb => {
                    const skillName = cb.getAttribute('data-skill');
                    lastCheckboxStates[skillName] = cb.checked;
                });
                console.log('Состояние чекбоксов сохранено после отметки:', lastCheckboxStates);
            } else {
                console.log('Чекбокс не найден для навыка:', skillName);
            }
            
            // Очищаем ссылку на текущий чекбокс
            currentIdpCheckbox = null;
            
            // Обновляем список задач ИПР
            console.log('=== ОБНОВЛЕНИЕ ИНТЕРФЕЙСА ===');
            console.log('Обновляем список задач ИПР для пользователя:', userId);
            
            // Загружаем свежие данные пользователя с задачами ИПР
            try {
                const response = await fetch('/api/user-dashboard/' + userId);
                const userData = await response.json();
                
                // Обновляем всю структуру currentUserData
                currentUserData = {
                    ...userData,
                    skills: userData.skillScores || {},
                    user: userData.user,
                    idpTasks: userData.idpTasks || []
                };
                
                // Обновляем таблицу навыков с правильными чекбоксами
                renderSkillsTable(currentUserData);
                
                // Обновляем виджет ИПР (чекбоксы будут восстановлены автоматически на основе задач ИПР)
                await renderIdpTasks(currentUserData);
            } catch (error) {
                console.error('Ошибка обновления данных пользователя:', error);
                // В случае ошибки просто обновляем виджет ИПР
                await renderIdpTasks(currentUserData);
            }
        } else {
            throw new Error(result.error || 'Ошибка создания задач');
        }
    } catch (error) {
        showError('Ошибка создания задач: ' + error.message);
    }
}

async function showQuestionsForSkill(skillName) {
    const userId = currentUserData.user.ID;
    openModal('<h2>Загрузка вопросов...</h2>');
    try {
        // Добавляем timestamp для принудительного обновления кэша
        const response = await fetch('/api/skill-details/' + encodeURIComponent(skillName) + '/' + userId + '?t=' + new Date().getTime());
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);

        let questionsHTML = data.questions.map(q => 
            '<div class="question-row" data-level="' + q.level + '">' +
                '<span class="question-text"><strong>Уровень ' + q.level + ':</strong> ' + q.text + '</span>' +
                '<div class="question-answers" data-answer="' + q.answer + '">' +
                    '<button class="answer-btn btn-yes">Да</button>' +
                    '<button class="answer-btn btn-no">Нет</button>' +
                '</div>' +
            '</div>'
        ).join('');

        const content = '<h2>Вопросы для навыка: ' + skillName + '</h2>' +
            '<p>Текущая оценка: <strong>' + data.currentGrade + '</strong></p>' +
            '<div id="questions-list-interactive" class="questions-list">' + questionsHTML + '</div>' +
            '<button class="modal-save-btn" onclick="saveQuestionAnswers(\'' + skillName.replace(/'/g, "\\'") + '\')">Сохранить изменения</button>';
        openModal(content);

        // Принудительно применяем стили к кнопкам на основе data-answer
        setTimeout(() => {
            const questionRows = document.querySelectorAll('.question-row');
            questionRows.forEach(row => {
                const answersDiv = row.querySelector('.question-answers');
                const answer = answersDiv.dataset.answer;
                const yesBtn = answersDiv.querySelector('.btn-yes');
                const noBtn = answersDiv.querySelector('.btn-no');
                
                // Сбрасываем все стили
                yesBtn.style.backgroundColor = '';
                yesBtn.style.color = '';
                yesBtn.style.borderColor = '';
                noBtn.style.backgroundColor = '';
                noBtn.style.color = '';
                noBtn.style.borderColor = '';
                
                // Применяем стили в зависимости от ответа
                if (answer === 'yes') {
                    yesBtn.style.backgroundColor = 'var(--color-progress-bar)';
                    yesBtn.style.color = 'white';
                    yesBtn.style.borderColor = 'var(--color-progress-bar)';
                } else if (answer === 'no') {
                    noBtn.style.backgroundColor = '#EF4444';
                    noBtn.style.color = 'white';
                    noBtn.style.borderColor = '#EF4444';
                }
            });
        }, 100);

        document.getElementById('questions-list-interactive').addEventListener('click', (e) => {
            if (!e.target.classList.contains('answer-btn')) return;
            const parentRow = e.target.closest('.question-row');
            const currentLevel = parseInt(parentRow.dataset.level, 10);
            const allRows = parentRow.parentElement.querySelectorAll('.question-row');
            
            if (e.target.classList.contains('btn-yes')) {
                allRows.forEach(row => {
                    if (parseInt(row.dataset.level, 10) <= currentLevel) {
                        row.querySelector('.question-answers').dataset.answer = 'yes';
                    }
                });
            } else {
                allRows.forEach(row => {
                    if (parseInt(row.dataset.level, 10) >= currentLevel) {
                        row.querySelector('.question-answers').dataset.answer = 'no';
                    }
                });
            }
            
            // Обновляем визуальные стили кнопок после изменения ответов
            allRows.forEach(row => {
                const answersDiv = row.querySelector('.question-answers');
                const answer = answersDiv.dataset.answer;
                const yesBtn = answersDiv.querySelector('.btn-yes');
                const noBtn = answersDiv.querySelector('.btn-no');
                
                // Сбрасываем все стили
                yesBtn.style.backgroundColor = '';
                yesBtn.style.color = '';
                yesBtn.style.borderColor = '';
                noBtn.style.backgroundColor = '';
                noBtn.style.color = '';
                noBtn.style.borderColor = '';
                
                // Применяем стили в зависимости от ответа
                if (answer === 'yes') {
                    yesBtn.style.backgroundColor = 'var(--color-progress-bar)';
                    yesBtn.style.color = 'white';
                    yesBtn.style.borderColor = 'var(--color-progress-bar)';
                } else if (answer === 'no') {
                    noBtn.style.backgroundColor = '#EF4444';
                    noBtn.style.color = 'white';
                    noBtn.style.borderColor = '#EF4444';
                }
            });
        });
    } catch (error) {
        openModal('<h2>Ошибка</h2><p>' + error.message + '</p>');
    }
}

async function saveQuestionAnswers(skillName) {
    const userId = currentUserData.user.ID;
    const answers = {};
    document.querySelectorAll('#questions-list-interactive .question-row').forEach(row => {
        const level = row.dataset.level;
        const answer = row.querySelector('.question-answers').dataset.answer;
        if (answer !== 'not_answered') { answers[level] = answer; }
    });

    try {
        const response = await fetch('/api/admin/user/' + userId + '/answers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ skillName, answers })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        
        showSuccess('Ответы для "' + skillName + '" сохранены.');
        closeModal();
        await selectUser(userId);
    } catch (error) {
        showError('Ошибка сохранения: ' + error.message);
    }
}

// Функции для "Все дизайнеры"
let allDesignersData = [];

function showAllDesigners() {
    console.log('Переходим в "Все дизайнеры"');
    if (allDesignersView) allDesignersView.classList.remove('hidden');
    if (userDetailsElement) userDetailsElement.classList.add('hidden');
    if (noUserSelectedElement) noUserSelectedElement.classList.add('hidden');
    if (stickyHeader) {
        console.log('Скрываем sticky header');
        stickyHeader.classList.add('hidden');
        stickyHeader.classList.remove('visible');
        stickyHeader.style.display = 'none';
    }
    loadAllDesigners();
}

async function loadAllDesigners() {
    try {
        console.log('Загружаем всех дизайнеров...');
        const response = await fetch('/api/all-designers');
        const data = await response.json();
        
        if (!response.ok) throw new Error(data.error);
        
        allDesignersData = data.designers || data;
        console.log('Дизайнеры получены:', allDesignersData);
        renderDesignersTable();
        
    } catch (error) {
        console.error('Ошибка загрузки дизайнеров:', error);
        showError('Ошибка загрузки дизайнеров: ' + error.message);
    }
}

function renderDesignersTable() {
    const designersTable = document.getElementById('designersTable');
    if (!designersTable) return;
    
    const tableHtml = '<table class="designers-table">' +
        '<thead>' +
            '<tr>' +
                '<th>Имя</th>' +
                '<th>Грейд</th>' +
            '</tr>' +
        '</thead>' +
        '<tbody>' +
            allDesignersData.map(designer => 
                '<tr>' +
                    '<td>' + designer.name + '</td>' +
                    '<td><span class="grade-badge">' + (designer.grade || designer.lastGrade || 'Не определен') + '</span></td>' +
                '</tr>'
            ).join('') +
        '</tbody>' +
    '</table>';
    
    designersTable.innerHTML = tableHtml;
}

function exportToXlsx() {
    if (!allDesignersData || allDesignersData.length === 0) {
        showError('Нет данных для экспорта');
        return;
    }
    
    // Создаем данные для экспорта (без ID)
    const exportData = allDesignersData.map(designer => ({
        'Имя': designer.name,
        'Грейд': designer.grade || designer.lastGrade || 'Не определен'
    }));
    
    // Создаем CSV контент
    const headers = Object.keys(exportData[0]);
    const csvContent = [
        headers.join(';'),
        ...exportData.map(row => headers.map(header => row[header]).join(';'))
    ].join('\n');
    
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'designers.csv';
    link.click();
}

// Функции для сохранения навыков
async function saveSkills() {
    if (!currentUserData) {
        console.error('currentUserData is null');
        return;
    }
    
    if (!currentUserData.user) {
        console.error('currentUserData.user is not available:', currentUserData);
        showError('Ошибка: данные пользователя недоступны');
        return;
    }
    
    // Проверяем разные возможные структуры поля user
    let userId = currentUserData.user.ID || currentUserData.user.id;
    if (!userId) {
        console.error('currentUserData.user.ID/id is not available:', currentUserData.user);
        showError('Ошибка: ID пользователя недоступен');
        return;
    }
    
    const skillInputs = document.querySelectorAll('#skills-table input[data-skill-name]');
    
    const updatedSkills = {};
    skillInputs.forEach((input) => {
        const skillName = input.getAttribute('data-skill-name');
        const grade = parseInt(input.value) || 0;
        updatedSkills[skillName] = grade;
    });
    
    try {
        const response = await fetch('/api/admin/user/' + userId + '/skills', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ updatedSkills: updatedSkills })
        });
        
        const result = await response.json();
        
        if (!response.ok) throw new Error(result.error || 'Ошибка сервера');
        
        showSuccess('Оценки успешно сохранены!');
        
        // Скрываем sticky save bar после успешного сохранения
        if (saveBar) saveBar.classList.remove('visible');
        
        // Загружаем свежие данные пользователя с обновленными оценками
        const currentUserId = currentUserData.user.ID || currentUserData.user.id;
        console.log('Сохраняем навыки для userId:', currentUserId);
        console.log('Текущий currentUserData.user:', currentUserData.user);
        
        const userResponse = await fetch('/api/user-dashboard/' + currentUserId);
        const userData = await userResponse.json();
        console.log('Получены данные пользователя:', userData);
        console.log('userData.user:', userData.user);
        
        // Преобразуем структуру данных для совместимости с админкой
        currentUserData = {
            ...userData,
            skills: userData.skillScores || {},
            user: userData.user // Убеждаемся, что user сохраняется
        };
        
        console.log('Обновленный currentUserData:', currentUserData);
        console.log('currentUserData.user после обновления:', currentUserData.user);
        
        // Обновляем таблицу навыков
        renderSkillsTable(currentUserData);
        
        // Обновляем виджет ИПР с новыми данными
        renderIdpTasks(currentUserData);
        
    } catch (error) {
        console.error('Ошибка сохранения:', error);
        showError('Ошибка сохранения: ' + error.message);
    }
}

// Функции для модального окна
function setupModal() {
    const modal = document.getElementById('modal-backdrop');
    const closeBtn = document.getElementById('modal-close-btn');
    
    if (closeBtn) {
        closeBtn.addEventListener('click', closeModal);
    }
    
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }
}

function closeModal() {
    const modal = document.getElementById('modal-backdrop');
    if (modal) modal.classList.add('hidden');
    
    // Сбрасываем состояние текущего чекбокса ИПР, если модальное окно было открыто для создания ИПР
    const modalBody = document.getElementById('modal-body');
    if (modalBody && modalBody.innerHTML.includes('ИПР для навыка:') && currentIdpCheckbox) {
        const skillName = currentIdpCheckbox.getAttribute('data-skill');
        console.log('Закрытие модального окна ИПР. idpTaskCreated:', idpTaskCreated, 'skillName:', skillName);
        
        // Если задача ИПР не была создана, сбрасываем чекбокс
        if (!idpTaskCreated) {
            currentIdpCheckbox.checked = false;
            console.log('Сброшен чекбокс для навыка:', skillName);
        } else {
            console.log('Чекбокс оставлен отмеченным для навыка:', skillName);
        }
        
        // Очищаем ссылку на текущий чекбокс
        currentIdpCheckbox = null;
    }
}

function openModal(content) {
    const modal = document.getElementById('modal-backdrop');
    const modalBody = document.getElementById('modal-body');
    if (modal && modalBody) {
        modalBody.innerHTML = content;
        modal.classList.remove('hidden');
    }
}

// Функции для sticky header
function setupStickyHeaderObserver() {
    const sentinel = document.getElementById('header-sentinel');
    const stickyHeader = document.getElementById('sticky-progress-header');
    
    if (!sentinel || !stickyHeader) return;
    
    // Убеждаемся, что sticky панель изначально скрыта
    stickyHeader.classList.add('hidden');
    stickyHeader.classList.remove('visible');
    
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                stickyHeader.classList.remove('visible');
                stickyHeader.classList.add('hidden');
            } else {
                stickyHeader.classList.remove('hidden');
                stickyHeader.classList.add('visible');
            }
        });
    });
    
    observer.observe(sentinel);
}

function updateStickyHeader(data) {
    const stickyHeader = document.getElementById('sticky-progress-header');
    if (!stickyHeader) return;
    
    const skillsToImproveCount = data.growthAreas.length;
    const skillWord = getNounPluralForm(skillsToImproveCount, 'навык', 'навыка', 'навыков');
    
    let progressHTML = '';
    if (data.nextGrade) {
        progressHTML = '<div class="grade-track"><div class="grade-names">' + data.currentGrade + ' <span>&rarr;</span> ' + data.nextGrade + '</div> <span class="progress-percent">' + data.progress + '%</span></div><div class="progress-bar-container"><div class="progress-bar-fill" style="width: ' + data.progress + '%"></div></div><div class="progress-text">Нужно улучшить ' + skillsToImproveCount + ' ' + skillWord + '</div>';
    } else {
        progressHTML = '<div class="grade-track">' + data.currentGrade + '</div><p>Это максимальный грейд!</p>';
    }
    
    stickyHeader.innerHTML = progressHTML;
}

function renderChart(data) {
    chartCategories = Object.keys(data.detailedCategoryData).sort((a, b) => ['Hard', 'Soft & Leadership'].indexOf(a) - ['Hard', 'Soft & Leadership'].indexOf(b));
    currentChartIndex = 0;
    updateChart();
}

function updateChart() {
    const chartWidget = document.getElementById('chart-carousel-widget');
    if (!chartCategories || chartCategories.length === 0) {
        if (chartWidget) chartWidget.style.display = 'none';
        return;
    }
    if (chartWidget) chartWidget.style.display = 'block';
    const categoryName = chartCategories[currentChartIndex];
    if (chartTitle) chartTitle.textContent = categoryName;
    renderChartForCategory(currentUserData.detailedCategoryData[categoryName]);
}

function switchChart(direction) {
    if (chartCategories.length === 0) return;
    
    currentChartIndex += direction;
    if (currentChartIndex < 0) currentChartIndex = chartCategories.length - 1;
    if (currentChartIndex >= chartCategories.length) currentChartIndex = 0;
    
    updateChart();
}

function renderChartForCategory(categoryData) {
    const ctx = document.getElementById('spiderChart').getContext('2d');
    if (spiderChartInstance) {
        spiderChartInstance.destroy();
    }
    if (!categoryData || Object.keys(categoryData).length < 2) {
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.font = "16px Inter";
        ctx.fillStyle = "#6B7280";
        ctx.textAlign = "center";
        ctx.fillText("Недостаточно данных.", ctx.canvas.width / 2, 50);
        return;
    }
    const labels = Object.keys(categoryData).map(l => formatChartLabels(l));
    const scores = Object.values(categoryData).map(d => d.count > 0 ? (d.total / d.count) : 0);
    const gridColor = '#E5E7EB', textColor = '#6B7280';
    spiderChartInstance = new Chart(ctx, {
        type: 'radar',
        data: {
            labels: labels,
            datasets: [{
                data: scores,
                fill: true,
                backgroundColor: 'rgba(79, 70, 229, 0.1)',
                borderColor: 'rgba(79, 70, 229, 1)'
            }]
        },
        options: {
            maintainAspectRatio: false,
            scales: {
                r: {
                    angleLines: { color: gridColor },
                    grid: { color: gridColor },
                    suggestedMin: 0,
                    suggestedMax: 4,
                    pointLabels: { color: textColor, font: { size: 12 } },
                    ticks: { display: false }
                }
            },
            plugins: {
                legend: { display: false }
            }
        }
    });
}

// Функции для уведомлений
function showSuccess(message) {
    showNotification(message, 'success');
}

function showError(message) {
    showNotification(message, 'error');
}

function showNotification(message, type) {
    const container = document.getElementById('notification-container');
    if (!container) return;
    
    const notification = document.createElement('div');
    notification.className = 'notification ' + type;
    notification.textContent = message;
    container.appendChild(notification);
    
    setTimeout(() => {
        notification.remove();
    }, 3000);
}

// Вспомогательные функции
function getNounPluralForm(count, one, few, many) {
    if (count % 10 === 1 && count % 100 !== 11) return one;
    if (count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 10 || count % 100 >= 20)) return few;
    return many;
}

function sanitizeClassName(str) {
    if (typeof str !== 'string') return '';
    return str.replace(/&/g, 'and').replace(/\s+/g, '-').replace(/[^a-zA-Z0-9-]/g, '').toLowerCase();
}

function formatChartLabels(label, maxLength = 20) {
    const words = label.split(' ');
    let currentLine = '';
    const lines = [];
    for (const word of words) {
        if ((currentLine + ' ' + word).trim().length > maxLength && currentLine.length > 0) {
            lines.push(currentLine.trim());
            currentLine = word;
        } else {
            currentLine += ' ' + word;
        }
    }
    lines.push(currentLine.trim());
    return lines;
}