const express = require('express');
const app = express();
const path = require('path');
const fs = require('fs').promises;
const bodyParser = require('body-parser');
const { Pool } = require('pg');

let connectionConfig;

// Se o DATABASE_URL existir (ambiente Render), use o banco de dados
if (process.env.DATABASE_URL) {
    connectionConfig = {
        connectionString: process.env.DATABASE_URL,
        ssl: {
            rejectUnauthorized: false
        }
    };
} else {
    // Se não (ambiente local), use um método de armazenamento local
    console.log("Aviso: Ambiente local. A API de usuários funcionará com o arquivo users.json.");
    
    // Esta parte do código vai salvar os usuários em um arquivo local para o teste
    const usersFile = path.join(__dirname, 'public', 'users.json');

    // Rota de Cadastro de Usuário (para o curl em ambiente local)
    app.post('/api/users', async (req, res) => {
        const { login, senha, role } = req.body;
        try {
            const data = await fs.readFile(usersFile, 'utf8');
            const users = JSON.parse(data);
            if (users.find(u => u.login === login)) {
                return res.status(409).json({ message: 'Usuário já existe.' });
            }
            const newUser = { login, senha, role };
            users.push(newUser);
            await fs.writeFile(usersFile, JSON.stringify(users, null, 2), 'utf8');
            res.status(201).json({ message: 'Usuário criado com sucesso.' });
        } catch (err) {
            if (err.code === 'ENOENT') {
                const users = [{ login, senha, role }];
                await fs.writeFile(usersFile, JSON.stringify(users, null, 2), 'utf8');
                return res.status(201).json({ message: 'Arquivo de usuários criado e usuário adicionado.' });
            }
            res.status(500).json({ message: 'Erro no servidor.' });
        }
    });

    // Rota de Login (para o ambiente local)
    app.post('/api/login', async (req, res) => {
        const { login, senha } = req.body;
        try {
            const data = await fs.readFile(usersFile, 'utf8');
            const users = JSON.parse(data);
            const user = users.find(u => u.login === login && u.senha === senha);
            if (user) {
                res.json({ role: user.role, message: 'Login bem-sucedido.' });
            } else {
                res.status(401).json({ message: 'Login ou senha incorretos.' });
            }
        } catch (err) {
            res.status(500).json({ message: 'Erro no servidor.' });
        }
    });
}

// Aponte para a pasta 'public' para servir arquivos estáticos
app.use(express.static(path.join(__dirname, 'public')));
app.use(bodyParser.json());

// Se o ambiente for Render, use a conexão com o banco de dados
if (connectionConfig) {
    const pool = new Pool(connectionConfig);

    // Rota de Login usando o banco de dados (Render)
    app.post('/api/login', async (req, res) => {
        const { login, senha } = req.body;
        try {
            const client = await pool.connect();
            const result = await client.query('SELECT role FROM users WHERE login = $1 AND senha = $2', [login, senha]);
            client.release();
            if (result.rows.length > 0) {
                res.json({ role: result.rows[0].role, message: 'Login bem-sucedido.' });
            } else {
                res.status(401).json({ message: 'Login ou senha incorretos.' });
            }
        } catch (err) {
            console.error('Erro ao fazer login:', err);
            res.status(500).json({ message: 'Erro no servidor.' });
        }
    });

    // Rota de Cadastro de Usuário (para o curl na Render)
    app.post('/api/users', async (req, res) => {
        const { login, senha, role } = req.body;
        try {
            const client = await pool.connect();
            const existingUser = await client.query('SELECT login FROM users WHERE login = $1', [login]);
            if (existingUser.rows.length > 0) {
                client.release();
                return res.status(409).json({ message: 'Usuário já existe.' });
            }
            await client.query('INSERT INTO users (login, senha, role) VALUES ($1, $2, $3)', [login, senha, role]);
            client.release();
            res.status(201).json({ message: 'Usuário criado com sucesso.' });
        } catch (err) {
            console.error('Erro ao criar usuário:', err);
            res.status(500).json({ message: 'Erro no servidor.' });
        }
    });
}

// Funções para manipular os arquivos JSON
const dataFiles = {
    os: 'os.json',
    almoxarifado: 'almoxarifado.json',
    producao: 'producao.json',
    pcp_programacao: 'pcp.json',
    expedicao: 'expedicao.json',
    requisicoes: 'requisicoes.json',
    mapa_pedidos: 'mapa_pedidos.json',
    objetivos: 'objetivos.json'
};

const getFilePath = (fileName) => path.join(__dirname, 'public', fileName);

app.get('/api/:type', async (req, res) => {
    const filePath = getFilePath(dataFiles[req.params.type]);
    try {
        const data = await fs.readFile(filePath, 'utf8');
        res.json(JSON.parse(data));
    } catch (err) {
        if (err.code === 'ENOENT') {
            res.json([]);
        } else {
            res.status(500).json({ message: 'Erro no servidor.' });
        }
    }
});

app.post('/api/:type', async (req, res) => {
    const filePath = getFilePath(dataFiles[req.params.type]);
    try {
        const data = await fs.readFile(filePath, 'utf8').catch(() => '[]');
        const list = JSON.parse(data);
        const newItem = { id: Date.now(), ...req.body };
        list.push(newItem);
        await fs.writeFile(filePath, JSON.stringify(list, null, 2), 'utf8');
        res.status(201).json(newItem);
    } catch (err) {
        res.status(500).json({ message: 'Erro no servidor.' });
    }
});

app.put('/api/:type/:id', async (req, res) => {
    const filePath = getFilePath(dataFiles[req.params.type]);
    const list = await fs.readFile(filePath, 'utf8').then(JSON.parse).catch(() => []);
    const updatedList = list.map(item => item.id == req.params.id ? { ...item, ...req.body } : item);
    await fs.writeFile(filePath, JSON.stringify(updatedList, null, 2), 'utf8');
    res.json(req.body);
});

app.delete('/api/:type/:id', async (req, res) => {
    const filePath = getFilePath(dataFiles[req.params.type]);
    const list = await fs.readFile(filePath, 'utf8').then(JSON.parse).catch(() => []);
    const updatedList = list.filter(item => item.id != req.params.id);
    await fs.writeFile(filePath, JSON.stringify(updatedList, null, 2), 'utf8');
    res.status(204).send();
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
});