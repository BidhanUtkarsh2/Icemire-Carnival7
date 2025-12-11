const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
// Enable CORS for all routes
app.use(cors({
    origin: '*',  // Allow all origins for development
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Serve main website at root
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'Website.html'));
});

// Serve static files from the project directory
app.use(express.static(__dirname));

// Log all API requests for debugging
app.use('/api', (req, res, next) => {
    console.log(`${req.method} ${req.url}`);
    next();
});

// Initialize database
const db = new sqlite3.Database('./registrations.db', (err) => {
    if (err) {
        console.error('Error opening database:', err.message);
    } else {
        console.log('Connected to SQLite database.');
        // Create registrations table if it doesn't exist
        db.run(`CREATE TABLE IF NOT EXISTS registrations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            grade TEXT NOT NULL,
            games TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (err) {
                console.error('Error creating table:', err.message);
            } else {
                console.log('Registrations table ready.');
            }
        });
    }
});

// API Routes

// Check if email exists
app.get('/api/check-email', (req, res) => {
    const { email } = req.query;
    
    if (!email) {
        return res.status(400).json({ 
            success: false, 
            message: 'Email parameter is required' 
        });
    }
    
    const sql = 'SELECT COUNT(*) as count FROM registrations WHERE LOWER(email) = LOWER(?)';
    
    db.get(sql, [email], (err, row) => {
        if (err) {
            console.error('Database error:', err.message);
            return res.status(500).json({ 
                success: false, 
                message: 'Error checking email' 
            });
        }
        
        res.json({ 
            success: true, 
            exists: row.count > 0 
        });
    });
});

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', message: 'Server is running' });
});

// Submit registration
app.post('/api/register', (req, res) => {
    const { name, email, grade, games } = req.body;

    // Validation
    if (!name || !email || !grade || !games || !Array.isArray(games) || games.length === 0) {
        return res.status(400).json({ 
            success: false, 
            message: 'Missing required fields or invalid data' 
        });
    }

    // Convert games array to JSON string for storage
    const gamesJson = JSON.stringify(games);

    // First check if email already exists
    const checkSql = 'SELECT COUNT(*) as count FROM registrations WHERE LOWER(email) = LOWER(?)';
    
    db.get(checkSql, [email], (err, row) => {
        if (err) {
            console.error('Database error:', err.message);
            return res.status(500).json({ 
                success: false, 
                message: 'Error checking email' 
            });
        }
        
        if (row.count > 0) {
            return res.status(400).json({ 
                success: false, 
                message: 'This email is already registered' 
            });
        }
        
        // Insert into database if email doesn't exist
        const sql = `INSERT INTO registrations (name, email, grade, games) VALUES (?, ?, ?, ?)`;
        
        db.run(sql, [name, email, grade, gamesJson], function(err) {
            if (err) {
                console.error('Database error:', err.message);
                return res.status(500).json({ 
                    success: false, 
                    message: 'Failed to save registration' 
                });
            }

            res.json({ 
                success: true, 
                message: 'Registration saved successfully',
                id: this.lastID 
            });
        });
    });
    
});

// Get all registrations (for admin/viewing purposes)
app.get('/api/registrations', (req, res) => {
    db.all('SELECT * FROM registrations ORDER BY timestamp DESC', [], (err, rows) => {
        if (err) {
            console.error('Database error:', err.message);
            return res.status(500).json({ 
                success: false, 
                message: 'Failed to fetch registrations' 
            });
        }

        // Parse games JSON strings back to arrays
        const registrations = rows.map(row => ({
            ...row,
            games: JSON.parse(row.games)
        }));

        res.json({ 
            success: true, 
            count: registrations.length,
            registrations 
        });
    });
});

// Get registration by ID
app.get('/api/registrations/:id', (req, res) => {
    const id = req.params.id;
    
    db.get('SELECT * FROM registrations WHERE id = ?', [id], (err, row) => {
        if (err) {
            console.error('Database error:', err.message);
            return res.status(500).json({ 
                success: false, 
                message: 'Failed to fetch registration' 
            });
        }

        if (!row) {
            return res.status(404).json({ 
                success: false, 
                message: 'Registration not found' 
            });
        }

        res.json({ 
            success: true, 
            registration: {
                ...row,
                games: JSON.parse(row.games)
            }
        });
    });
});

// Delete registration by ID
app.delete('/api/registrations/:id', (req, res) => {
    console.log('DELETE request received:', req.method, req.url, req.params);
    const id = req.params.id;
    
    if (!id || isNaN(id)) {
        return res.status(400).json({ 
            success: false, 
            message: 'Invalid registration ID' 
        });
    }
    
    db.run('DELETE FROM registrations WHERE id = ?', [id], function(err) {
        if (err) {
            console.error('Database error:', err.message);
            return res.status(500).json({ 
                success: false, 
                message: 'Failed to delete registration' 
            });
        }

        if (this.changes === 0) {
            return res.status(404).json({ 
                success: false, 
                message: 'Registration not found' 
            });
        }

        console.log('Registration deleted successfully:', id);
        res.json({ 
            success: true, 
            message: 'Registration deleted successfully' 
        });
    });
});

// Get game statistics
app.get('/api/game-stats', (req, res) => {
    db.all('SELECT games FROM registrations', [], (err, rows) => {
        if (err) {
            console.error('Database error:', err.message);
            return res.status(500).json({ 
                success: false, 
                message: 'Failed to fetch game statistics' 
            });
        }

        // Count occurrences of each game
        const gameCounts = {};
        
        rows.forEach(row => {
            try {
                const games = JSON.parse(row.games);
                if (Array.isArray(games)) {
                    games.forEach(game => {
                        gameCounts[game] = (gameCounts[game] || 0) + 1;
                    });
                }
            } catch (e) {
                console.error('Error parsing games:', e);
            }
        });

        // Convert to array and sort by count (descending)
        const gameStats = Object.entries(gameCounts)
            .map(([game, count]) => ({ game, count }))
            .sort((a, b) => b.count - a.count);

        res.json({ 
            success: true, 
            gameStats 
        });
    });
});

// 404 handler for API routes (must be BEFORE static middleware)
app.use('/api/*', (req, res) => {
    console.log('API 404:', req.method, req.url);
    res.status(404).json({ 
        success: false, 
        message: 'API endpoint not found' 
    });
});

// Serve static files AFTER API routes
app.use(express.static(__dirname));

// Route to serve admin page
app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin.html'));
});

// Start the server
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server is running on http://localhost:${PORT}`);
    console.log(`Admin panel available at http://localhost:${PORT}/admin`);
    console.log(`API endpoints available at http://localhost:${PORT}/api`);
});

// Graceful shutdown
process.on('SIGINT', () => {
    db.close((err) => {
        if (err) {
            console.error('Error closing database:', err.message);
        } else {
            console.log('Database connection closed.');
        }
        process.exit(0);
    });
});

