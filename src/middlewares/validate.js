export function validate(schemas) {
  return function validateRequest(req, _res, next) {
    try {
      const validated = {
        body: req.body ?? {},
        query: req.query,
        params: req.params,
      };
      if (schemas.body) validated.body = schemas.body.parse(req.body ?? {});
      if (schemas.query) validated.query = schemas.query.parse(req.query);
      if (schemas.params) validated.params = schemas.params.parse(req.params);
      req.validated = validated;
      next();
    } catch (error) {
      next(error);
    }
  };
}
