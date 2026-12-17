const mongoose = require('mongoose');

const complaintSchema = new mongoose.Schema(
  {
    citizen: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      required: true,
      enum: ['Reported', 'Verified', 'Assigned', 'In Progress', 'Resolved'],
      default: 'Reported',
    },
    severity: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
    },
    imageUrl: {
      type: String,
      trim: true,
    },
    imageMetadata: {
      publicId: {
        type: String,
        trim: true,
      },
      format: {
        type: String,
        trim: true,
      },
      width: {
        type: Number,
      },
      height: {
        type: Number,
      },
      bytes: {
        type: Number,
      },
      originalFilename: {
        type: String,
        trim: true,
      },
      uploadedAt: {
        type: Date,
      },
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        required: true,
      },
      coordinates: {
        type: [Number],
        required: true,
        validate: {
          validator: function (val) {
            return (
              Array.isArray(val) &&
              val.length === 2 &&
              typeof val[0] === 'number' &&
              typeof val[1] === 'number'
            );
          },
          message: 'Coordinates must be an array of two numbers: [longitude, latitude]',
        },
      },
    },
    aiDetection: {
      detectedObject: {
        type: String,
      },
      confidence: {
        type: Number,
      },
    },
    aiSeverity: {
      type: String,
      enum: ['Low', 'Medium', 'High', 'Critical'],
    },
    duplicateCheck: {
      isDuplicate: {
        type: Boolean,
      },
      duplicateOf: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Complaint',
      },
      similarityScore: {
        type: Number,
      },
    },
    locationVerification: {
      verified: {
        type: Boolean,
      },
      source: {
        type: String,
      },
      checkedAt: {
        type: Date,
      },
    },
    department: {
      type: String,
      trim: true,
    },
    zone: {
      type: String,
      trim: true,
    },
    ward: {
      type: String,
      trim: true,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    verifiedAt: {
      type: Date,
    },
    assignedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    assignedTeamName: {
      type: String,
      trim: true,
    },
    assignedTeamId: {
      type: String,
      trim: true,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    assignedAt: {
      type: Date,
    },
    startedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    startedAt: {
      type: Date,
    },
    resolutionNote: {
      type: String,
      trim: true,
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    resolvedAt: {
      type: Date,
    },
    resolvedImageUrl: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// 2dsphere index for geospatial queries (nearby complaint search, duplicate clustering)
complaintSchema.index({ location: '2dsphere' });

const Complaint = mongoose.model('Complaint', complaintSchema);

module.exports = Complaint;
