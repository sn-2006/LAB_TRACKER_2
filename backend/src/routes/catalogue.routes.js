'use strict';
// Laboratory and subject management (Phase 9A). Teacher only. HTTP mapping only; rules in CatalogueService.
//   GET  /api/laboratories[?active=true]          PATCH /api/laboratories/:id    POST /api/laboratories
//   GET  /api/subjects[?active=true]              PATCH /api/subjects/:id        POST /api/subjects
//   GET  /api/subjects/:id/students               PUT   /api/subjects/:id/students  { usns: [...] }
//   GET  /api/lab-assistants   PUT /api/lab-assistants/:id/laboratory { lab_id }   PATCH /api/lab-assistants/:id { is_active }
const { toAppError } = require('../http/app-error');
const v = require('../validation/validators');

function registerCatalogueRoutes(app, { catalogueService, requireAuth, logger }) {
  const onlyActive = (req) => req.query.active === 'true';
  const audit = (event, req, fields) => logger.info(event, { teacher_id: req.user.teacher_id, ...fields, correlation_id: req.correlationId });

  app.get('/api/laboratories', requireAuth, async (req, res, next) => {
    try { res.json(await catalogueService.listLaboratories({ includeInactive: !onlyActive(req) })); } catch (error) { next(toAppError(error, 'Failed to list laboratories')); }
  });

  app.post('/api/laboratories', requireAuth, async (req, res, next) => {
    try {
      const lab = await catalogueService.createLaboratory(req.body);
      audit('catalogue.lab.create', req, { lab_id: lab.lab_id });
      res.status(201).json(lab);
    } catch (error) { next(toAppError(error, 'Failed to create laboratory')); }
  });

  app.patch('/api/laboratories/:id', requireAuth, async (req, res, next) => {
    try {
      const lab = await catalogueService.updateLaboratory(v.positiveInteger(req.params.id, 'laboratory id'), req.body);
      audit('catalogue.lab.update', req, { lab_id: lab.lab_id });
      res.json(lab);
    } catch (error) { next(toAppError(error, 'Failed to update laboratory')); }
  });

  app.get('/api/subjects', requireAuth, async (req, res, next) => {
    try { res.json(await catalogueService.listSubjects({ includeInactive: !onlyActive(req) })); } catch (error) { next(toAppError(error, 'Failed to list subjects')); }
  });

  app.post('/api/subjects', requireAuth, async (req, res, next) => {
    try {
      const subject = await catalogueService.createSubject(req.body);
      audit('catalogue.subject.create', req, { subject_id: subject.subject_id });
      res.status(201).json(subject);
    } catch (error) { next(toAppError(error, 'Failed to create subject')); }
  });

  app.patch('/api/subjects/:id', requireAuth, async (req, res, next) => {
    try {
      const subject = await catalogueService.updateSubject(v.positiveInteger(req.params.id, 'subject id'), req.body);
      audit('catalogue.subject.update', req, { subject_id: subject.subject_id });
      res.json(subject);
    } catch (error) { next(toAppError(error, 'Failed to update subject')); }
  });

  app.get('/api/subjects/:id/students', requireAuth, async (req, res, next) => {
    try { res.json(await catalogueService.listEnrolled(v.positiveInteger(req.params.id, 'subject id'))); } catch (error) { next(toAppError(error, 'Failed to list enrolment')); }
  });

  app.put('/api/subjects/:id/students', requireAuth, async (req, res, next) => {
    try {
      const id = v.positiveInteger(req.params.id, 'subject id');
      const students = await catalogueService.setEnrollment(id, req.body ? req.body.usns : undefined);
      audit('catalogue.subject.enrol', req, { subject_id: id, enrolled: students.length });
      res.json(students);
    } catch (error) { next(toAppError(error, 'Failed to update enrolment')); }
  });
}

function registerAssistantAdminRoutes(app, { catalogueService, requireAuth, logger }) {
  const audit = (event, req, fields) => logger.info(event, { teacher_id: req.user.teacher_id, ...fields, correlation_id: req.correlationId });
  app.get('/api/lab-assistants', requireAuth, async (req, res, next) => {
    try { res.json(await catalogueService.listAssistants()); } catch (error) { next(toAppError(error, 'Failed to list Lab Assistants')); }
  });
  app.put('/api/lab-assistants/:id/laboratory', requireAuth, async (req, res, next) => {
    try {
      const id = v.positiveInteger(req.params.id, 'assistant id');
      const labId = v.positiveInteger(req.body ? req.body.lab_id : undefined, 'lab_id');
      const row = await catalogueService.assignAssistant(id, labId);
      audit('catalogue.assistant.assign', req, { assistant_id: id, lab_id: labId });
      res.json(row);
    } catch (error) { next(toAppError(error, 'Failed to assign Lab Assistant')); }
  });
  app.patch('/api/lab-assistants/:id', requireAuth, async (req, res, next) => {
    try {
      const id = v.positiveInteger(req.params.id, 'assistant id');
      const row = await catalogueService.setAssistantActive(id, req.body ? req.body.is_active : undefined);
      audit('catalogue.assistant.active', req, { assistant_id: id, is_active: row.is_active });
      res.json(row);
    } catch (error) { next(toAppError(error, 'Failed to update Lab Assistant')); }
  });
}

module.exports = { registerCatalogueRoutes, registerAssistantAdminRoutes };
