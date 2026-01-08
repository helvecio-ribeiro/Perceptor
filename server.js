const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const db = require('./db');

const app = express();

app.use(bodyParser.json());
app.use(session({
  secret: 'gbm-perceptor-secret-key',
  resave: false,
  saveUninitialized: false
}));
app.use(express.static('public'));
app.use('/static', express.static('static'));

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-cache');
  next();
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/jobs', require('./routes/jobs'));
app.use('/api/users', require('./routes/users'));
app.use('/api/runs', require('./routes/runs'));
app.use('/api/engines', require('./routes/engines'));
app.use('/api/settings', require('./routes/settings'));

app.listen(3000, () => {
  console.log('GBM Perceptor MVP server running on port 3000');
});