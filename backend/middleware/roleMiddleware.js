/**
 * Role-based authorization middleware factory for UrbanResolve AI.
 * Checks whether the authenticated user (req.user) possesses one of the allowed roles.
 *
 * Expected UrbanResolve roles:
 * - 'citizen'
 * - 'officer'
 * - 'field_staff'
 * - 'admin'
 *
 * @param {...string} allowedRoles - One or more roles allowed to access the route
 * @returns {Function} Express middleware function (req, res, next)
 */
const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        message: 'Not authorized, user profile not found',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: 'Access forbidden: insufficient role permissions',
      });
    }

    next();
  };
};

module.exports = {
  authorize,
};
