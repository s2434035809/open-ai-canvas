package handler

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"yingce/backend/internal/service"
)

func registerEcommerceExecutionRoutes(r *gin.RouterGroup, svc *service.Service) {
	r.POST("/ecommerce/executions/batch", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		policy, available := loadRuntimePolicy(c, svc)
		if !available || !enforceRateLimit(c, "tasks:"+user.ID, policy.Request.TaskCreatePerMinute, time.Minute) {
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
		var req service.EcommerceBatchExecutionRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		project, err := svc.StartEcommerceBatchExecution(user.ID, req)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, project)
	})
	createExecution := func(autoPackage bool) gin.HandlerFunc {
		return func(c *gin.Context) {
			user, err := currentUser(c, svc)
			if err != nil {
				failService(c, err)
				return
			}
			policy, available := loadRuntimePolicy(c, svc)
			if !available || !enforceRateLimit(c, "tasks:"+user.ID, policy.Request.TaskCreatePerMinute, time.Minute) {
				return
			}
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 2<<20)
			var req service.EcommerceExecutionRequest
			if err := c.ShouldBindJSON(&req); err != nil {
				fail(c, http.StatusBadRequest, err)
				return
			}
			if (req.Draft.AutoPackage != nil) != autoPackage {
				failService(c, service.BadAuthRequest("自动套餐请使用对应的生成入口"))
				return
			}
			project, err := svc.StartEcommerceExecution(user.ID, req)
			if err != nil {
				failService(c, err)
				return
			}
			ok(c, project)
		}
	}
	r.POST("/ecommerce/executions", createExecution(false))
	r.POST("/ecommerce/executions/auto-package", createExecution(true))
	r.POST("/ecommerce/projects/:id/execution/confirm", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1024)
		var req struct {
			Decision string `json:"decision"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		project, err := svc.ConfirmEcommerceExecution(user.ID, c.Param("id"), req.Decision)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, project)
	})
	r.POST("/ecommerce/projects/:id/execution/retry", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		project, err := svc.RetryEcommerceExecution(user.ID, c.Param("id"), c.Query("taskId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, project)
	})
	r.POST("/ecommerce/projects/:id/execution/regenerate", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		policy, available := loadRuntimePolicy(c, svc)
		if !available || !enforceRateLimit(c, "tasks:"+user.ID, policy.Request.TaskCreatePerMinute, time.Minute) {
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 256<<10)
		var req service.EcommerceRegenerateImageRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		project, task, err := svc.RegenerateEcommerceExecutionImage(user.ID, c.Param("id"), req)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"project": project, "task": task})
	})
	r.DELETE("/ecommerce/projects/:id/current-batch", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1024)
		var req struct {
			Revision int64 `json:"revision"`
		}
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		project, ids, err := svc.DeleteEcommerceBatch(user.ID, c.Param("id"), req.Revision)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"project": project, "assetIds": ids})
	})
	r.POST("/ecommerce/tryon/knowledge", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8<<10)
		var req service.EcommerceTryOnKnowledgeRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		if err := svc.RequireEcommerceTryOn(user.ID, req.Function); err != nil {
			failService(c, err)
			return
		}
		result, err := svc.EcommerceTryOnKnowledge(req)
		if err != nil {
			failService(c, err)
			return
		}
		c.Header("Cache-Control", "private, no-store")
		ok(c, result)
	})
}
