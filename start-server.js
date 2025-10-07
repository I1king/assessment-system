const { spawn } = require('child_process');
const path = require('path');

console.log('🚀 Запуск системы управления оценками...');

let serverProcess = null;

function startServer() {
    console.log('📡 Запуск сервера...');
    
    serverProcess = spawn('node', ['server.js'], {
        stdio: 'inherit',
        cwd: __dirname
    });
    
    serverProcess.on('exit', (code, signal) => {
        console.log(`\n⚠️  Сервер завершился с кодом: ${code}, сигнал: ${signal}`);
        
        if (code === 0) {
            console.log('🔄 Перезапуск сервера через 3 секунды...');
            setTimeout(() => {
                startServer();
            }, 3000);
        } else {
            console.log('❌ Ошибка сервера. Перезапуск через 5 секунд...');
            setTimeout(() => {
                startServer();
            }, 5000);
        }
    });
    
    serverProcess.on('error', (error) => {
        console.error('❌ Ошибка запуска сервера:', error);
        setTimeout(() => {
            startServer();
        }, 5000);
    });
}

// Обработка сигналов завершения
process.on('SIGINT', () => {
    console.log('\n🛑 Получен сигнал завершения. Остановка сервера...');
    if (serverProcess) {
        serverProcess.kill('SIGTERM');
    }
    process.exit(0);
});

process.on('SIGTERM', () => {
    console.log('\n🛑 Получен сигнал завершения. Остановка сервера...');
    if (serverProcess) {
        serverProcess.kill('SIGTERM');
    }
    process.exit(0);
});

// Запускаем сервер
startServer();


